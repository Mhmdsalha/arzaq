import { AccountType, Region, UserRole } from "@prisma/client";
import { hash } from "bcryptjs";

import { prisma } from "../src/lib/prisma";
import { categories, skillCategorySlug, skills, slugify } from "./reference-data";

async function upsertCategories() {
  for (const category of categories) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      update: category,
      create: category,
    });
  }
}

async function upsertSkills() {
  const categoryIds = new Map(
    (await prisma.category.findMany({ select: { id: true, slug: true } })).map((c) => [c.slug, c.id]),
  );

  for (const name of skills) {
    const slug = slugify(name);
    const categoryId = categoryIds.get(skillCategorySlug(name) ?? "") ?? null;

    await prisma.skill.upsert({
      where: { slug },
      update: { name, categoryId },
      create: { name, slug, categoryId },
    });
  }
}

async function upsertAdmin(email: string, password: string) {
  const passwordHash = await hash(password, 12);
  const admin = await prisma.user.upsert({
    where: { email },
    update: {
      name: "مدير أرزاق",
      role: UserRole.ADMIN,
      accountType: AccountType.CLIENT,
      isVerified: true,
    },
    create: {
      name: "مدير أرزاق",
      email,
      passwordHash,
      role: UserRole.ADMIN,
      accountType: AccountType.CLIENT,
      isVerified: true,
    },
  });

  await prisma.profile.upsert({
    where: { userId: admin.id },
    update: {
      region: Region.ONLINE,
      bio: "حساب إدارة المنصة.",
      isTrusted: true,
      isAvailable: false,
    },
    create: {
      userId: admin.id,
      region: Region.ONLINE,
      bio: "حساب إدارة المنصة.",
      isTrusted: true,
      isAvailable: false,
    },
  });
}

async function main() {
  await upsertCategories();
  await upsertSkills();

  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    await upsertAdmin(ADMIN_EMAIL.trim().toLowerCase(), ADMIN_PASSWORD);
    console.log("تم تجهيز التصنيفات والمهارات وحساب المدير.");
    return;
  }

  console.log("تم تجهيز التصنيفات والمهارات. لإنشاء مدير، اضبط ADMIN_EMAIL وADMIN_PASSWORD.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
