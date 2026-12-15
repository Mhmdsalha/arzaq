import { randomInt, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { hashSync } from "bcryptjs";

import { prisma } from "@/lib/prisma";

export const PASSWORD = "Correct@1234";
const passwordHash = hashSync(PASSWORD, 4);

export function createUser(data: Partial<Prisma.UserCreateInput> = {}) {
  return prisma.user.create({
    data: {
      name: "مستخدم اختبار",
      email: `${randomUUID()}@example.com`,
      phone: `05${randomInt(10_000_000, 99_999_999)}`,
      passwordHash,
      isVerified: true,
      ...data,
    },
    include: { profile: true },
  });
}

export function createCategory() {
  const slug = randomUUID();

  return prisma.category.create({
    data: { name: slug, slug, icon: "Box" },
  });
}

export async function createListing(
  sellerId: string,
  data: Partial<Prisma.ListingUncheckedCreateInput> = {},
) {
  const category = await createCategory();

  return prisma.listing.create({
    data: {
      title: "منتج",
      description: "وصف المنتج",
      type: "PHYSICAL",
      price: "19.90",
      deliveryMethod: "IN_PERSON",
      region: "GAZA_CITY",
      quantity: 1,
      status: "ACTIVE",
      sellerId,
      categoryId: category.id,
      ...data,
    },
  });
}

export async function createJobPost(
  authorId: string,
  data: Partial<Prisma.JobPostUncheckedCreateInput> = {},
) {
  const category = await createCategory();

  return prisma.jobPost.create({
    data: {
      code: randomUUID(),
      title: "طلب",
      description: "وصف الطلب",
      region: "GAZA_CITY",
      workMode: "ONLINE",
      status: "OPEN",
      authorId,
      categoryId: category.id,
      ...data,
    },
  });
}

export function countFulfilled(results: PromiseSettledResult<unknown>[]) {
  return results.filter((result) => result.status === "fulfilled").length;
}
