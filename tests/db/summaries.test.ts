import { beforeEach, describe, expect, it } from "vitest";

import type { AiSettings } from "@/lib/ai/config";
import { prisma } from "@/lib/prisma";
import { reviewThemesPrompt } from "@/services/ai/review-themes";
import { summarizeDispute } from "@/services/disputes/dispute-summary";
import {
  getDisputeEvidenceKey,
  openOrderDispute,
  respondToDispute,
} from "@/services/order.service";
import {
  getReviewSummary,
  readNewReviews,
  resetReviewReading,
} from "@/services/reviews/review-summary";
import { createJobPost, createListing, createUser } from "./factories";

const settings: AiSettings = {
  apiKey: "test-key",
  model: "openai/gpt-oss-120b",
  fastModel: "openai/gpt-oss-20b",
  enabledFeatures: new Set(["REVIEW_SUMMARY", "DISPUTE_SUMMARY"]),
  dailyRequestLimit: 1_000,
  userDailyLimit: 1_000,
  timeoutMs: 1_000,
  geminiApiKey: undefined,
  embeddingModel: "test-embedding",
  searchDailyLimit: 1_000,
};

/** A fake Groq that answers with `reply(input)` and counts its calls. */
function fakeGroq(reply: (input: unknown) => unknown) {
  const calls: unknown[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
    const data = body.messages.at(-1)!.content;
    const input = JSON.parse(data.slice(data.indexOf("{"), data.lastIndexOf("}") + 1));
    calls.push(input);

    return Response.json({
      choices: [{ message: { content: JSON.stringify(reply(input)) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  }) as unknown as typeof fetch;

  return { fetchImpl, calls };
}

const COMMENTS = [
  "شغل نظيف وملتزم بالموعد",
  "شغل نظيف بس السعر غالي",
  "تأخر يوم عن الموعد",
  "شغل نظيف، أنصح فيه",
  "تعامل راقي",
  "تأخر كثير",
];

async function providerWithReviews(comments: string[]) {
  const provider = await createUser({
    accountType: "PROVIDER",
    profile: { create: { region: "GAZA_CITY" } },
  });

  for (const comment of comments) {
    const client = await createUser();
    const job = await createJobPost(client.id, { status: "COMPLETED" });
    await prisma.review.create({
      data: { rating: 4, comment, giverId: client.id, receiverId: provider.id, jobPostId: job.id },
    });
  }

  return provider;
}

/** Marks the themes a reader would, with exact quotes. */
function readThemes(input: unknown) {
  const { reviews } = input as { reviews: Array<{ id: string; comment: string }> };

  return {
    reviews: reviews.map(({ id, comment }) => ({
      id,
      mentions: [
        ...(comment.includes("شغل نظيف")
          ? [{ theme: "QUALITY", positive: true, quote: "شغل نظيف" }]
          : []),
        ...(comment.includes("تأخر")
          ? [{ theme: "ON_TIME", positive: false, quote: comment.split(" ").slice(0, 2).join(" ") }]
          : []),
      ],
    })),
  };
}

beforeEach(() => {
  resetReviewReading();
});

describe("review summary", () => {
  it("counts themes from the stored reading, once there are 5 written reviews", async () => {
    const provider = await providerWithReviews(COMMENTS);
    const groq = fakeGroq(readThemes);

    expect((await getReviewSummary(provider.id)).summary).toBeNull();
    expect(await readNewReviews(provider.id, { settings, fetchImpl: groq.fetchImpl })).toBe(6);

    const { summary, unread } = await getReviewSummary(provider.id);
    expect(unread).toBe(0);
    expect(summary).toEqual({
      reviewsRead: 6,
      themes: [
        { theme: "QUALITY", positive: true, count: 3, quote: "شغل نظيف" },
        { theme: "ON_TIME", positive: false, count: 2, quote: "تأخر يوم" },
      ],
    });

    // Nothing new to read: no second call.
    await readNewReviews(provider.id, { settings, fetchImpl: groq.fetchImpl });
    expect(groq.calls).toHaveLength(1);
  });

  it("stores nothing when the AI quotes words that are not in a review", async () => {
    const provider = await providerWithReviews(COMMENTS);
    const groq = fakeGroq((input) => {
      const reply = readThemes(input);
      reply.reviews[0].mentions = [{ theme: "PRICE", positive: true, quote: "أرخص سعر بغزة" }];
      return reply;
    });

    expect(await readNewReviews(provider.id, { settings, fetchImpl: groq.fetchImpl })).toBe(0);
    expect(
      await prisma.reviewInsight.count({ where: { review: { receiverId: provider.id } } }),
    ).toBe(0);
  });

  it("does not show under 5 written reviews, and ignores reviews without text", async () => {
    const provider = await providerWithReviews([...COMMENTS.slice(0, 4), "", ""]);
    const groq = fakeGroq(readThemes);

    await readNewReviews(provider.id, { settings, fetchImpl: groq.fetchImpl });
    expect(await getReviewSummary(provider.id)).toEqual({ summary: null, unread: 0 });
  });

  it("reads again after the prompt changes", async () => {
    const provider = await providerWithReviews(COMMENTS);
    await prisma.reviewInsight.createMany({
      data: (await prisma.review.findMany({ where: { receiverId: provider.id } })).map(
        (review) => ({
          reviewId: review.id,
          version: "review-themes@0",
          themes: [],
        }),
      ),
    });

    expect((await getReviewSummary(provider.id)).unread).toBe(6);
    expect(reviewThemesPrompt.version).not.toBe("review-themes@0");
  });
});

async function disputedOrder() {
  const seller = await createUser();
  const buyer = await createUser();
  const listing = await createListing(seller.id, { title: "كيكة عيد ميلاد", price: "80" });
  const order = await prisma.order.create({
    data: {
      listingId: listing.id,
      buyerId: buyer.id,
      quantity: 1,
      totalPrice: "80",
      status: "CONFIRMED",
      respondedAt: new Date(),
    },
  });
  const picture = `dispute-evidence/${buyer.id}/1-abc.webp`;
  await openOrderDispute(order.id, buyer.id, "وصلت الكيكة مكسورة من الطرف.", [picture]);

  return { seller, buyer, order, picture };
}

describe("disputes", () => {
  it("refuses pictures the buyer did not upload", async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const listing = await createListing(seller.id);
    const order = await prisma.order.create({
      data: { listingId: listing.id, buyerId: buyer.id, totalPrice: "19.90", status: "CONFIRMED" },
    });

    await expect(
      openOrderDispute(order.id, buyer.id, "مشكلة في الطلب هنا", [
        `dispute-evidence/${seller.id}/1-abc.webp`,
      ]),
    ).rejects.toThrow("الصور");
  });

  it("lets only the seller answer, once, while the dispute is open", async () => {
    const { seller, buyer, order } = await disputedOrder();

    await expect(respondToDispute(order.id, buyer.id, "ليس من حقي الرد هنا")).rejects.toThrow(
      "غير موجود",
    );
    await respondToDispute(order.id, seller.id, "سلمتها سليمة بالموعد.", [
      `dispute-evidence/${seller.id}/2-def.png`,
    ]);
    await expect(respondToDispute(order.id, seller.id, "رد ثاني على نفس الطلب")).rejects.toThrow(
      "سبق",
    );

    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved.sellerResponse).toBe("سلمتها سليمة بالموعد.");
    expect(saved.sellerEvidence).toHaveLength(1);
  });

  it("shows dispute pictures only to the buyer, the seller and admins", async () => {
    const { seller, buyer, order, picture } = await disputedOrder();
    const stranger = await createUser();
    const as = (userId: string, isAdmin = false) => ({ userId, isAdmin });

    expect(await getDisputeEvidenceKey(order.id, "buyer", 0, as(buyer.id))).toBe(picture);
    expect(await getDisputeEvidenceKey(order.id, "buyer", 0, as(seller.id))).toBe(picture);
    expect(await getDisputeEvidenceKey(order.id, "buyer", 0, as(stranger.id, true))).toBe(picture);
    expect(await getDisputeEvidenceKey(order.id, "buyer", 0, as(stranger.id))).toBeNull();
    expect(await getDisputeEvidenceKey(order.id, "buyer", 5, as(buyer.id))).toBeNull();
    expect(await getDisputeEvidenceKey(order.id, "seller", 0, as(buyer.id))).toBeNull();
  });

  it("summarises from both sides' words, saves it, and summarises again after a new answer", async () => {
    const { seller, order } = await disputedOrder();
    const admin = await createUser({ role: "ADMIN" });
    const groq = fakeGroq((input) => {
      const facts = input as { buyer: { says: string }; seller: { says: string | null } };

      return {
        buyerSays: ["الكيكة وصلت مكسورة من الطرف"],
        sellerSays: facts.seller.says ? ["سلّمها سليمة وبالموعد"] : [],
        bothAgree: facts.seller.says ? ["الطلب كيكة واحدة بسعر 80 شيكل"] : [],
        inDispute: facts.seller.says ? ["هل كانت سليمة عند التسليم؟"] : [],
        notStated: ["ما تظهره الصورة المرفقة"],
      };
    });
    const options = { settings, fetchImpl: groq.fetchImpl };

    const first = await summarizeDispute(order.id, admin.id, options);
    expect(first?.sellerSays).toEqual([]);
    expect(groq.calls[0]).toMatchObject({
      order: { item: "كيكة عيد ميلاد", quantity: 1, totalShekels: 80 },
      buyer: { says: "وصلت الكيكة مكسورة من الطرف.", pictures: 1 },
      seller: { says: null, pictures: 0 },
    });

    await summarizeDispute(order.id, admin.id, options);
    expect(groq.calls).toHaveLength(1);

    await respondToDispute(order.id, seller.id, "سلمتها سليمة بالموعد.");
    const second = await summarizeDispute(order.id, admin.id, options);
    expect(groq.calls).toHaveLength(2);
    expect(second?.sellerSays).toEqual(["سلّمها سليمة وبالموعد"]);
  });

  it("does not show a summary that takes a side", async () => {
    const { order } = await disputedOrder();
    const admin = await createUser({ role: "ADMIN" });
    const groq = fakeGroq(() => ({
      buyerSays: ["الكيكة وصلت مكسورة"],
      sellerSays: [],
      bothAgree: [],
      inDispute: ["البائع مخطئ"],
      notStated: [],
    }));

    await expect(
      summarizeDispute(order.id, admin.id, { settings, fetchImpl: groq.fetchImpl }),
    ).rejects.toMatchObject({ code: "failed_check" });
  });
});
