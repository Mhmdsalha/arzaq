import { createHash } from "crypto";

import { type AiSettings } from "@/lib/ai/config";
import { currentAiSettings } from "@/lib/ai/switches";
import { generateStructured } from "@/lib/ai/generate";
import { prisma } from "@/lib/prisma";
import {
  type DisputeFacts,
  type DisputeSummary,
  disputeSummaryPrompt,
  disputeSummarySchema,
} from "@/services/ai/dispute-summary";

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

/** What the AI is given: the order facts and both sides' own words, nothing else. */
export async function loadDisputeFacts(orderId: string): Promise<DisputeFacts | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      quantity: true,
      totalPrice: true,
      createdAt: true,
      respondedAt: true,
      disputedAt: true,
      disputeReason: true,
      disputeEvidence: true,
      sellerResponse: true,
      sellerEvidence: true,
      listing: { select: { title: true } },
    },
  });

  if (!order?.disputedAt || !order.disputeReason) {
    return null;
  }

  return {
    order: {
      item: order.listing.title,
      quantity: order.quantity,
      totalShekels: order.totalPrice.toNumber(),
      orderedOn: day(order.createdAt)!,
      sellerAnsweredOn: day(order.respondedAt),
      disputedOn: day(order.disputedAt)!,
    },
    buyer: { says: order.disputeReason, pictures: order.disputeEvidence.length },
    seller: { says: order.sellerResponse, pictures: order.sellerEvidence.length },
  };
}

/** Changed facts give a new key, so a seller's answer makes a new summary. */
function cacheKey(orderId: string, facts: DisputeFacts) {
  return createHash("sha256")
    .update(`${disputeSummaryPrompt.version}\n${orderId}\n${JSON.stringify(facts)}`)
    .digest("hex");
}

/** A summary made earlier for exactly these facts, or null. Never calls the AI. */
export async function getSavedDisputeSummary(
  orderId: string,
  facts: DisputeFacts,
): Promise<DisputeSummary | null> {
  const saved = await prisma.aiAnswerCache.findUnique({
    where: { key: cacheKey(orderId, facts) },
    select: { value: true },
  });
  const parsed = saved ? disputeSummarySchema.safeParse(saved.value) : null;

  return parsed?.success ? parsed.data : null;
}

/** Asked for by an admin. Throws AiError when the AI is off, over its limit or fails. */
export async function summarizeDispute(
  orderId: string,
  adminId: string,
  options: { settings?: AiSettings; fetchImpl?: typeof fetch } = {},
): Promise<DisputeSummary | null> {
  const facts = await loadDisputeFacts(orderId);

  if (!facts) {
    return null;
  }

  const saved = await getSavedDisputeSummary(orderId, facts);

  if (saved) {
    return saved;
  }

  const { data } = await generateStructured(disputeSummaryPrompt, facts, {
    userId: adminId,
    settings: options.settings ?? (await currentAiSettings()),
    fetchImpl: options.fetchImpl,
  });
  const key = cacheKey(orderId, facts);

  await prisma.aiAnswerCache.upsert({
    where: { key },
    create: { key, feature: "DISPUTE_SUMMARY", value: data },
    update: { value: data },
  });

  return data;
}
