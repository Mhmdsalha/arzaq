import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

import { categories, skillCategorySlug, skills, slugify } from "../../prisma/reference-data";
import { PASSWORD, accounts, e2eDatabaseUrl } from "./support/env";
import { startMailServer } from "./support/mail-server";

/** Builds a known starting point: empty tables, reference data, and three ready accounts. */
export default async function globalSetup() {
  const url = e2eDatabaseUrl();

  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: url },
    stdio: "pipe",
  });

  const prisma = new PrismaClient({ datasourceUrl: url });

  try {
    await resetTables(prisma);
    await seed(prisma);
  } finally {
    await prisma.$disconnect();
  }

  const mailServer = await startMailServer();

  return () => new Promise<void>((resolve) => mailServer.close(() => resolve()));
}

async function resetTables(prisma: PrismaClient) {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;

  if (tables.length > 0) {
    const list = tables.map(({ tablename }) => `"public"."${tablename}"`).join(", ");
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
  }
}

async function seed(prisma: PrismaClient) {
  await prisma.category.createMany({
    data: categories.map((category) => ({ ...category, id: category.slug })),
  });
  await prisma.skill.createMany({
    data: skills.map((name) => ({
      name,
      slug: slugify(name),
      categoryId: skillCategorySlug(name) ?? null,
    })),
  });

  const passwordHash = await hash(PASSWORD, 4);
  const skill = await prisma.skill.findFirstOrThrow({ where: { name: "تصميم جرافيك" } });

  await prisma.user.create({
    data: {
      ...accounts.admin,
      passwordHash,
      role: "ADMIN",
      isVerified: true,
      profile: { create: { region: "ONLINE" } },
    },
  });

  await prisma.user.create({
    data: {
      ...accounts.provider,
      passwordHash,
      accountType: "PROVIDER",
      isVerified: true,
      profile: {
        create: {
          region: "GAZA_CITY",
          title: "مصمم جرافيك",
          bio: "أصمم الشعارات والهويات البصرية للمشاريع الصغيرة.",
          skills: { create: { skillId: skill.id } },
        },
      },
    },
  });

  const seller = await prisma.user.create({
    data: {
      ...accounts.seller,
      passwordHash,
      accountType: "PROVIDER",
      isVerified: true,
      profile: { create: { region: "CENTRAL" } },
    },
  });

  const category = await prisma.category.findFirstOrThrow({ where: { slug: "daily" } });

  await prisma.listing.create({
    data: {
      title: "صابون زيت زيتون بلدي",
      description: "صابون مصنوع يدوياً من زيت الزيتون، القطعة 100 غرام.",
      type: "PHYSICAL",
      price: "12.50",
      deliveryMethod: "IN_PERSON",
      region: "CENTRAL",
      quantity: 5,
      status: "ACTIVE",
      sellerId: seller.id,
      categoryId: category.id,
    },
  });
}
