import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { getStorePlanLimit, STORE_PLAN_DURATION_DAYS } from "@/constants/store-plans";
import { prisma } from "@/lib/prisma";
import type { CreateListingInput } from "@/schemas/listing.schema";
import { createListing, getSellerStoreStats } from "@/services/listing.service";
import { getPublicProviders } from "@/services/profile.service";
import {
  approveStorePlanPaymentRequest,
  createStorePlanPaymentRequest,
  getPaymentProofKey,
  rejectStorePlanPaymentRequest,
} from "@/services/store-plan.service";
import {
  countFulfilled,
  createCategory,
  createListing as insertListing,
  createUser,
} from "./factories";

const DAY = 24 * 60 * 60 * 1000;
const proofKey = (userId: string) => `payment-proofs/${userId}/${randomUUID()}.png`;

function requestPlan(userId: string, key = proofKey(userId)) {
  return createStorePlanPaymentRequest(userId, {
    targetPlan: "MAJDAL",
    method: "PAYPAL",
    proofKey: key,
  });
}

async function listingInput(images: string[] = []): Promise<CreateListingInput> {
  const category = await createCategory();

  return {
    title: "خدمة تصميم شعار",
    description: "تصميم شعار احترافي مع ثلاث مراجعات وملفات مفتوحة.",
    type: "SERVICE",
    categoryId: category.id,
    region: "GAZA_CITY",
    price: 25.5,
    priceLabel: "",
    deliveryMethod: "ONLINE",
    deliveryTime: "",
    quantity: null,
    images,
    tags: [],
  };
}

describe("plan payments", () => {
  it("activates the plan once, for a limited period", async () => {
    const seller = await createUser({ accountType: "PROVIDER" });
    const { id } = await requestPlan(seller.id);
    const results = await Promise.allSettled([
      approveStorePlanPaymentRequest(id),
      approveStorePlanPaymentRequest(id),
      rejectStorePlanPaymentRequest(id),
    ]);
    const request = await prisma.storePlanPaymentRequest.findUniqueOrThrow({ where: { id } });
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });

    expect(countFulfilled(results)).toBe(1);

    if (request.status === "APPROVED") {
      const days = (updated.storePlanExpiresAt!.getTime() - Date.now()) / DAY;
      expect(updated.storePlan).toBe("MAJDAL");
      expect(Math.round(days)).toBe(STORE_PLAN_DURATION_DAYS);
    } else {
      expect(updated.storePlan).toBe("GAZA");
    }
  });

  it("refuses a proof that belongs to someone else", async () => {
    const [seller, other] = await Promise.all([createUser(), createUser()]);

    await expect(requestPlan(seller.id, proofKey(other.id))).rejects.toThrow();
    await expect(requestPlan(seller.id, "https://evil.example/a.png")).rejects.toThrow();
  });

  it("shows a proof to its owner and to admins only", async () => {
    const [seller, other] = await Promise.all([createUser(), createUser()]);
    const key = proofKey(seller.id);
    const { id } = await requestPlan(seller.id, key);

    expect(await getPaymentProofKey(id, { userId: seller.id, isAdmin: false })).toBe(key);
    expect(await getPaymentProofKey(id, { userId: other.id, isAdmin: true })).toBe(key);
    expect(await getPaymentProofKey(id, { userId: other.id, isAdmin: false })).toBeNull();
  });
});

describe("plan limits", () => {
  it("applies the free limit again after the plan ends", async () => {
    const seller = await createUser({
      accountType: "PROVIDER",
      storePlan: "QUDS",
      storePlanExpiresAt: new Date(Date.now() - DAY),
    });

    for (let count = 0; count < getStorePlanLimit("GAZA"); count += 1) {
      await insertListing(seller.id);
    }

    expect(await getSellerStoreStats(seller.id)).toMatchObject({
      storePlan: "GAZA",
      storePlanExpiresAt: null,
    });
    await expect(createListing(await listingInput(), seller.id)).rejects.toThrow();
  });
});

describe("listing images", () => {
  it("accepts only images the seller uploaded", async () => {
    const [seller, other] = await Promise.all([
      createUser({ accountType: "PROVIDER" }),
      createUser(),
    ]);
    const url = (userId: string) =>
      `https://images.example.com/listings/${userId}/${randomUUID()}.png`;

    for (const image of ["https://evil.example/track.png", url(other.id)]) {
      await expect(createListing(await listingInput([image]), seller.id)).rejects.toThrow();
    }

    const { id } = await createListing(await listingInput([url(seller.id)]), seller.id);
    const saved = await prisma.listing.findUniqueOrThrow({ where: { id } });
    expect(saved.price.toString()).toBe("25.5");
  });
});

describe("provider search", () => {
  it("filters and counts in the database", async () => {
    const marker = randomUUID();
    const field = await prisma.category.upsert({
      where: { slug: "field" },
      update: {},
      create: { name: "ميداني", slug: "field" },
    });
    const skill = await prisma.skill.upsert({
      where: { slug: "سباكة" },
      update: { categoryId: field.id },
      create: { name: "سباكة", slug: "سباكة", categoryId: field.id },
    });

    for (let index = 0; index < 12; index += 1) {
      await createUser({
        name: `${marker} ${index}`,
        accountType: "PROVIDER",
        profile: {
          create: {
            region: index < 11 ? "RAFAH" : "CENTRAL",
            skills: { create: { skillId: skill.id } },
          },
        },
      });
    }

    const search = { q: marker, category: "field", region: "RAFAH" as const };
    const [first, second, otherCategory] = await Promise.all([
      getPublicProviders(search),
      getPublicProviders({ ...search, page: 2 }),
      getPublicProviders({ ...search, category: "education" }),
    ]);

    expect(first).toMatchObject({ total: 11, totalPages: 2 });
    expect(first.items).toHaveLength(10);
    expect(second.items).toHaveLength(1);
    expect(otherCategory.total).toBe(0);
  });
});
