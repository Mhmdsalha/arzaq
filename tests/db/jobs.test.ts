import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { approveJobPost } from "@/services/admin.service";
import { completeJob, getJobById, getJobsWithFilters } from "@/services/job.service";
import { acceptOffer, createOffer } from "@/services/offer.service";
import { getPublicProviderById } from "@/services/profile.service";
import { createReview } from "@/services/review.service";
import { countFulfilled, createJobPost, createUser } from "./factories";

const offerInput = (jobPostId: string) => ({
  jobPostId,
  message: "أستطيع تنفيذ هذا الطلب بجودة عالية.",
  priceMin: "90",
  priceMax: "120",
  priceUnit: "PROJECT" as const,
  duration: "يومان",
});
const yesterday = () => new Date(Date.now() - 24 * 60 * 60 * 1000);

async function setup() {
  const [client, first, second] = await Promise.all([
    createUser(),
    createUser({ accountType: "PROVIDER", profile: { create: { region: "GAZA_CITY" } } }),
    createUser({ accountType: "PROVIDER", profile: { create: { region: "GAZA_CITY" } } }),
  ]);

  return { client, first, second, job: await createJobPost(client.id) };
}

describe("job lifecycle", () => {
  it("accepts one offer when two are accepted at the same time", async () => {
    const { client, first, second, job } = await setup();
    const offers = await Promise.all([
      createOffer(offerInput(job.id), first.id),
      createOffer(offerInput(job.id), second.id),
    ]);
    const results = await Promise.allSettled(
      offers.map((offer) => acceptOffer(offer.id, client.id)),
    );
    const statuses = await prisma.offer.findMany({
      where: { jobPostId: job.id },
      select: { status: true },
      orderBy: { status: "asc" },
    });

    expect(countFulfilled(results)).toBe(1);
    expect(statuses.map(({ status }) => status).sort()).toEqual(["ACCEPTED", "REJECTED"]);
  });

  it("opens reviews and counts the job only after the owner confirms completion", async () => {
    const { client, first, job } = await setup();
    const offer = await createOffer(offerInput(job.id), first.id);
    const review = () =>
      createReview({ receiverId: first.id, jobPostId: job.id, rating: 5 }, client.id);

    await expect(completeJob(job.id, client.id)).rejects.toThrow();
    await acceptOffer(offer.id, client.id);
    await expect(review()).rejects.toThrow();
    expect((await getPublicProviderById(first.id))?.completedJobs).toBe(0);
    await expect(completeJob(job.id, first.id)).rejects.toThrow();

    await completeJob(job.id, client.id);
    await review();
    expect(await prisma.jobPost.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({
      status: "COMPLETED",
      completedAt: expect.any(Date),
    });
  });

  it("does not let a review decision reopen a job that is already running", async () => {
    const client = await createUser();
    const job = await createJobPost(client.id, { status: "IN_PROGRESS" });

    await expect(approveJobPost(job.id)).rejects.toThrow();
  });
});

describe("expired jobs", () => {
  it("are hidden from visitors, still open to the owner, and take no offers", async () => {
    const { client, first } = await setup();
    const job = await createJobPost(client.id, { title: "منتهي", expiresAt: yesterday() });
    const { items } = await getJobsWithFilters({ q: job.code });

    expect(items).toEqual([]);
    expect(await getJobById(job.id)).toBeNull();
    expect(await getJobById(job.id, client.id)).not.toBeNull();
    await expect(createOffer(offerInput(job.id), first.id)).rejects.toThrow();
  });
});

describe("category filter", () => {
  it("accepts the slug and the id", async () => {
    const client = await createUser();
    const job = await createJobPost(client.id);
    const category = await prisma.category.findUniqueOrThrow({ where: { id: job.categoryId } });

    for (const value of [category.id, category.slug]) {
      const { items } = await getJobsWithFilters({ category: value });
      expect(items.map(({ id }) => id)).toEqual([job.id]);
    }
  });
});
