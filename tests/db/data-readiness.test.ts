import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import type { ProfileInput } from "@/schemas/profile.schema";
import { createOffer, updateOffer } from "@/services/offer.service";
import { cancelOrder, createOrder, updateOrderStatus } from "@/services/order.service";
import { getProfileByUserId, getPublicProviders, updateProfile } from "@/services/profile.service";
import { createCategory, createJobPost, createListing, createUser } from "./factories";

function profileInput(overrides: Partial<ProfileInput> = {}): ProfileInput {
  return {
    name: "مقدم خدمة",
    title: "فني كهرباء",
    bio: "تمديدات وصيانة كهرباء منزلية.",
    bioEn: "",
    region: "GAZA_CITY",
    workMode: "FIELD",
    isAvailable: true,
    showWhatsapp: false,
    skills: [],
    whatsapp: "",
    avatarUrl: "",
    portfolioUrls: [],
    priceMin: "",
    priceMax: "",
    priceUnit: "",
    yearsExperience: "",
    serviceAreas: [],
    workingDays: [],
    workFrom: "",
    workTo: "",
    ...overrides,
  };
}

describe("provider details", () => {
  it("saves price, experience, areas and hours, and reads them back for the form", async () => {
    const provider = await createUser({ accountType: "PROVIDER" });

    await updateProfile(
      provider.id,
      profileInput({
        priceMin: "50",
        priceMax: "",
        priceUnit: "VISIT",
        yearsExperience: "8",
        // The home region is dropped: it is already the provider's region.
        serviceAreas: ["CENTRAL", "GAZA_CITY", "CENTRAL"],
        workingDays: [4, 0, 1],
        workFrom: "08:00",
        workTo: "16:00",
      }),
    );

    const stored = await prisma.profile.findUniqueOrThrow({ where: { userId: provider.id } });
    expect(stored.priceMin?.toString()).toBe("50");
    expect(stored.priceMax?.toString()).toBe("50");
    expect(stored).toMatchObject({
      priceUnit: "VISIT",
      yearsExperience: 8,
      serviceAreas: ["CENTRAL"],
      workingHours: { days: [0, 1, 4], from: "08:00", to: "16:00" },
    });

    const editor = await getProfileByUserId(provider.id);
    expect(editor?.profile).toMatchObject({
      priceMin: "50",
      priceUnit: "VISIT",
      yearsExperience: "8",
      workingDays: [0, 1, 4],
      workFrom: "08:00",
    });

    await updateProfile(provider.id, profileInput());
    expect(
      await prisma.profile.findUniqueOrThrow({ where: { userId: provider.id } }),
    ).toMatchObject({ priceMin: null, priceUnit: null, yearsExperience: null, workingHours: null });
  });

  it("refuses a backwards price range even when written directly", async () => {
    const provider = await createUser({
      accountType: "PROVIDER",
      profile: { create: { region: "RAFAH" } },
    });

    await expect(
      prisma.profile.update({
        where: { userId: provider.id },
        data: { priceMin: "80", priceMax: "50", priceUnit: "HOUR" },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.profile.update({ where: { userId: provider.id }, data: { priceMin: "80" } }),
    ).rejects.toThrow();
  });
});

describe("provider search", () => {
  it("finds a provider by a region they serve and by a category of their skills", async () => {
    const category = await createCategory();
    const skill = await prisma.skill.create({
      data: { name: randomUUID(), slug: randomUUID(), categoryId: category.id },
    });
    const provider = await createUser({
      accountType: "PROVIDER",
      profile: {
        create: {
          region: "NORTH_GAZA",
          serviceAreas: ["KHAN_YOUNIS"],
          skills: { create: { skillId: skill.id } },
        },
      },
    });
    const ids = async (filters: Parameters<typeof getPublicProviders>[0]) =>
      (await getPublicProviders(filters)).items.map((item) => item.id);

    expect(await ids({ region: "KHAN_YOUNIS", category: category.slug })).toContain(provider.id);
    expect(await ids({ region: "NORTH_GAZA", category: category.slug })).toContain(provider.id);
    expect(await ids({ region: "RAFAH", category: category.slug })).not.toContain(provider.id);
  });
});

describe("structured offer prices", () => {
  it("stores the range, and replaces an older free-text price only when a new one is given", async () => {
    const [client, provider] = await Promise.all([
      createUser(),
      createUser({ accountType: "PROVIDER" }),
    ]);
    const job = await createJobPost(client.id);
    const base = { message: "أستطيع تنفيذ هذا الطلب خلال يومين.", duration: "" };

    const offer = await createOffer(
      { ...base, jobPostId: job.id, priceMin: "100", priceMax: "150", priceUnit: "PROJECT" },
      provider.id,
    );
    const stored = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } });
    expect([stored.priceMin?.toString(), stored.priceMax?.toString(), stored.priceUnit]).toEqual([
      "100",
      "150",
      "PROJECT",
    ]);

    await prisma.offer.update({
      where: { id: offer.id },
      data: { price: "حسب الاتفاق", priceMin: null, priceMax: null, priceUnit: null },
    });
    await updateOffer(
      offer.id,
      { ...base, priceMin: "", priceMax: "", priceUnit: "" },
      provider.id,
    );
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })).price).toBe(
      "حسب الاتفاق",
    );

    await updateOffer(
      offer.id,
      { ...base, priceMin: "90", priceMax: "", priceUnit: "PROJECT" },
      provider.id,
    );
    expect(await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })).toMatchObject({
      price: null,
      priceUnit: "PROJECT",
    });
  });
});

describe("seller response time", () => {
  async function newOrder() {
    const [seller, buyer] = await Promise.all([
      createUser({ accountType: "PROVIDER" }),
      createUser(),
    ]);
    const listing = await createListing(seller.id, { quantity: 3 });
    const order = await createOrder(
      { listingId: listing.id, quantity: 1, note: "", contactMethod: "PLATFORM", address: "" },
      buyer.id,
    );
    const read = () => prisma.order.findUniqueOrThrow({ where: { id: order.id } });

    return { seller, buyer, order, read };
  }

  it("records the seller's first answer and keeps it", async () => {
    const { seller, order, read } = await newOrder();

    await updateOrderStatus(order.id, "CONFIRMED", seller.id);
    const first = (await read()).respondedAt;
    expect(first).toBeInstanceOf(Date);

    await updateOrderStatus(order.id, "IN_PROGRESS", seller.id);
    expect((await read()).respondedAt).toEqual(first);
  });

  it("does not count a buyer cancelling as a seller answer", async () => {
    const { buyer, order, read } = await newOrder();

    await cancelOrder(order.id, buyer.id);
    expect((await read()).respondedAt).toBeNull();
  });
});
