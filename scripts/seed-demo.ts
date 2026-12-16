import { randomBytes } from "node:crypto";
import { PrismaClient, type Prisma, type Region } from "@prisma/client";
import { hash } from "bcryptjs";

import { skillCategorySlug } from "../prisma/reference-data";
import { demoServices, familyNames, firstNames, reviewComments } from "./demo/services";

/**
 * Fills a development database with about 150 believable providers, their reviews and
 * past jobs, and some open jobs with offers. Search, price estimates and summaries need
 * this much data to be tested at all.
 *
 * Every demo account uses an @demo.arzaq.test address and cannot log in. Running it again
 * replaces the previous demo data and nothing else.
 *
 *   npm run db:seed:demo -- --confirm
 */

const DEMO_DOMAIN = "demo.arzaq.test";
const PROVIDERS = 150;
const CLIENTS = 25;
const OPEN_JOBS = 40;
const regions: Region[] = ["NORTH_GAZA", "GAZA_CITY", "CENTRAL", "KHAN_YOUNIS", "RAFAH"];
const neighbours: Record<Region, Region[]> = {
  NORTH_GAZA: ["GAZA_CITY"],
  GAZA_CITY: ["NORTH_GAZA", "CENTRAL"],
  CENTRAL: ["GAZA_CITY", "KHAN_YOUNIS"],
  KHAN_YOUNIS: ["CENTRAL", "RAFAH"],
  RAFAH: ["KHAN_YOUNIS"],
  ONLINE: [],
};
const regionNames: Record<Region, string> = {
  NORTH_GAZA: "شمال غزة",
  GAZA_CITY: "مدينة غزة",
  CENTRAL: "الوسطى",
  KHAN_YOUNIS: "خانيونس",
  RAFAH: "رفح",
  ONLINE: "أونلاين",
};

const prisma = new PrismaClient();

// The same data on every run, so evaluation files can refer to it.
let state = 20_261_216;
function random() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
const chance = (probability: number) => random() < probability;
const between = (min: number, max: number) => Math.floor(min + random() * (max - min + 1));
const roundPrice = (value: number) => (value < 50 ? Math.round(value) : Math.round(value / 5) * 5);

async function main() {
  assertSafeTarget();

  const skills = await prisma.skill.findMany({
    select: { id: true, name: true, categoryId: true },
  });
  const categories = await prisma.category.findMany({ select: { id: true, slug: true } });

  if (skills.length === 0 || categories.length === 0) {
    throw new Error(
      "No categories or skills. Run `npm run db:seed` or `npm run db:provision` first.",
    );
  }

  const removed = await prisma.user.deleteMany({
    where: { email: { endsWith: `@${DEMO_DOMAIN}` } },
  });
  console.log(`Removed ${removed.count} old demo accounts.`);

  // Nobody knows this password, so demo accounts cannot be used to log in.
  const passwordHash = await hash(randomBytes(24).toString("hex"), 10);
  const categoryIdBySlug = new Map(categories.map((category) => [category.slug, category.id]));
  const services = skills.filter((skill) => demoServices[skill.name]);
  const clientIds = await createClients(passwordHash);
  const providers: Array<{
    id: string;
    skill: (typeof services)[number];
    region: Region;
    quality: number;
  }> = [];

  for (let index = 0; index < PROVIDERS; index += 1) {
    const skill = pickService(services);
    const provider = await createProvider(index, skill, services, passwordHash);
    providers.push({ ...provider, skill });
  }

  let reviews = 0;
  for (const provider of providers) {
    reviews += await createPastWork(provider, clientIds, categoryIdBySlug);
  }

  const openJobs = await createOpenJobs(providers, clientIds, categoryIdBySlug);
  const quotes = await createPastQuotes(providers, clientIds, categoryIdBySlug);
  console.log(
    `Created ${clientIds.length} clients, ${providers.length} providers, ${reviews} reviews, ${openJobs} open jobs and ${quotes} past quotes.`,
  );
}

// Field and daily work make up most requests in Gaza, though most listed skills are digital.
const categoryWeights: Array<[string, number]> = [
  ["field", 0.38],
  ["digital", 0.3],
  ["daily", 0.17],
  ["education", 0.15],
];

function pickService<T extends { name: string }>(services: T[]) {
  let roll = random();
  const slug = categoryWeights.find(([, weight]) => (roll -= weight) < 0)?.[0] ?? "digital";

  return pick(services.filter((service) => skillCategorySlug(service.name) === slug));
}

function assertSafeTarget() {
  if (!process.argv.includes("--confirm")) {
    throw new Error("This writes demo accounts. Run it with --confirm on a development database.");
  }

  if (process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error("Refusing to add demo data in production.");
  }
}

async function createClients(passwordHash: string) {
  const ids: string[] = [];

  for (let index = 0; index < CLIENTS; index += 1) {
    const isFemale = chance(0.5);
    const user = await prisma.user.create({
      data: {
        name: `${pick(isFemale ? firstNames.female : firstNames.male)} ${pick(familyNames)}`,
        email: `client-${String(index + 1).padStart(3, "0")}@${DEMO_DOMAIN}`,
        passwordHash,
        isVerified: true,
        profile: { create: { region: pick(regions) } },
      },
      select: { id: true },
    });
    ids.push(user.id);
  }

  return ids;
}

async function createProvider(
  index: number,
  skill: { id: string; name: string; categoryId: string | null },
  services: Array<{ id: string; name: string; categoryId: string | null }>,
  passwordHash: string,
) {
  const service = demoServices[skill.name];
  const isFemaleService = ["تنظيف", "تجميل وعناية", "خياطة", "طبخ منزلي", "رعاية أطفال"].includes(
    skill.name,
  );
  const isFemale = isFemaleService || chance(0.35);
  const region = pick(regions);
  const isOnline = service.workMode === "ONLINE";
  // About one profile in five is left thin, the way real new accounts look.
  const isThin = chance(0.2);
  const years = isThin && chance(0.5) ? null : between(0, 18);
  const [low, high] = service.price;
  const priceMin = roundPrice(low + random() * (high - low) * 0.6);
  const priceMax = chance(0.4) ? priceMin : roundPrice(priceMin * (1.2 + random() * 0.8));
  const hasPrice = !isThin && chance(0.75);
  const related = services.filter(
    (other) => other.categoryId === skill.categoryId && other.id !== skill.id,
  );
  const extraSkills = [...new Set(Array.from({ length: between(0, 2) }, () => pick(related)))]
    .filter(Boolean)
    .map((other) => other.id);
  const hours = !isThin && chance(0.6) ? pick(workingHourPatterns) : null;

  const user = await prisma.user.create({
    data: {
      name: `${pick(isFemale ? firstNames.female : firstNames.male)} ${pick(familyNames)}`,
      email: `provider-${String(index + 1).padStart(3, "0")}@${DEMO_DOMAIN}`,
      passwordHash,
      accountType: "PROVIDER",
      isVerified: true,
      createdAt: new Date(Date.now() - between(5, 400) * 86_400_000),
      profile: {
        create: {
          title: isThin && chance(0.5) ? null : service.title,
          bio: isThin
            ? pick([null, service.title, `${service.work[0]}.`])
            : buildBio(service, region, years),
          region,
          workMode: service.workMode,
          serviceAreas: !isOnline && chance(0.5) ? neighbours[region] : [],
          isAvailable: chance(0.85),
          isTrusted: !isThin && chance(0.15),
          yearsExperience: years,
          ...(hasPrice
            ? { priceMin: String(priceMin), priceMax: String(priceMax), priceUnit: service.unit }
            : {}),
          ...(hours ? { workingHours: hours } : {}),
          skills: { create: [skill.id, ...extraSkills].map((skillId) => ({ skillId })) },
        },
      },
    },
    select: { id: true },
  });

  // Each provider has a steady quality, so their reviews agree with each other.
  return { id: user.id, region, quality: isThin ? 3 + random() * 1.5 : 3.2 + random() * 1.8 };
}

const workingHourPatterns: Prisma.InputJsonValue[] = [
  { days: [0, 1, 2, 3, 4], from: "08:00", to: "16:00" },
  { days: [6, 0, 1, 2, 3, 4], from: "09:00", to: "18:00" },
  { days: [0, 1, 2, 3, 4, 5, 6], from: "10:00", to: "22:00" },
  { days: [0, 2, 4], from: "16:00", to: "20:00" },
  { days: [5, 6], from: "09:00", to: "15:00" },
];

function buildBio(service: (typeof demoServices)[string], region: Region, years: number | null) {
  const where = service.workMode === "ONLINE" ? "أعمل أونلاين" : `أعمل في ${regionNames[region]}`;
  const experience =
    years === null || years === 0
      ? ""
      : ` بخبرة ${years} ${years <= 10 ? (years === 1 ? "سنة" : years === 2 ? "سنتين" : "سنوات") : "سنة"}`;
  const closing = pick([
    "ألتزم بالمواعيد وأتفق على السعر قبل البدء.",
    "أرسل صوراً من أعمال سابقة عند الطلب.",
    "أفضّل الاتفاق على التفاصيل قبل البدء حتى تكون النتيجة واضحة.",
    "",
  ]);

  return `${service.title}${experience}، ${where}. أقدم: ${service.work.join("، ")}. ${closing}`.trim();
}

async function createPastWork(
  provider: { id: string; skill: { name: string }; region: Region; quality: number },
  clientIds: string[],
  categoryIdBySlug: Map<string, string>,
) {
  if (!chance(0.65)) {
    return 0;
  }

  const service = demoServices[provider.skill.name];
  const categoryId = categoryIdBySlug.get(skillCategorySlug(provider.skill.name) ?? "");

  if (!categoryId) {
    return 0;
  }

  const count = Math.min(between(1, 6) * between(1, 5), 30);
  const ratings: number[] = [];

  for (let index = 0; index < count; index += 1) {
    const clientId = pick(clientIds);
    const rating = Math.max(1, Math.min(5, Math.round(provider.quality + (random() - 0.5) * 1.6)));
    const comment = chance(0.3)
      ? null
      : pick(
          rating >= 4
            ? reviewComments.good
            : rating === 3
              ? reviewComments.mixed
              : reviewComments.bad,
        );
    const finishedAt = new Date(Date.now() - between(3, 300) * 86_400_000);
    const priceMin = roundPrice(
      service.price[0] + random() * (service.price[1] - service.price[0]),
    );

    const job = await prisma.jobPost.create({
      data: {
        code: `DEMO-${randomBytes(4).toString("hex").toUpperCase()}`,
        title: `${pick(service.work)}`,
        description: `مطلوب ${service.title} لـ${pick(service.work)}. التفاصيل عند التواصل.`,
        region: service.workMode === "ONLINE" ? "ONLINE" : provider.region,
        workMode: service.workMode,
        status: "COMPLETED",
        completedAt: finishedAt,
        createdAt: new Date(finishedAt.getTime() - between(1, 10) * 86_400_000),
        authorId: clientId,
        categoryId,
        offers: {
          create: {
            message: `أستطيع تنفيذ المطلوب، ${pick(["خلال يومين", "هذا الأسبوع", "في أقرب وقت"])}.`,
            priceMin: String(priceMin),
            priceMax: String(priceMin),
            priceUnit: service.unit,
            status: "ACCEPTED",
            providerId: provider.id,
          },
        },
      },
      select: { id: true },
    });

    await prisma.review.create({
      data: {
        rating,
        comment,
        createdAt: finishedAt,
        giverId: clientId,
        receiverId: provider.id,
        jobPostId: job.id,
      },
    });
    ratings.push(rating);
  }

  await prisma.profile.update({
    where: { userId: provider.id },
    data: {
      totalReviews: ratings.length,
      avgRating:
        Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 10) / 10,
    },
  });

  return ratings.length;
}

async function createOpenJobs(
  providers: Array<{ id: string; skill: { name: string }; region: Region }>,
  clientIds: string[],
  categoryIdBySlug: Map<string, string>,
) {
  let created = 0;

  for (let index = 0; index < OPEN_JOBS; index += 1) {
    const anchor = pick(providers);
    const service = demoServices[anchor.skill.name];
    const categoryId = categoryIdBySlug.get(skillCategorySlug(anchor.skill.name) ?? "");

    if (!categoryId) {
      continue;
    }

    const bidders = providers
      .filter((provider) => provider.skill.name === anchor.skill.name)
      .slice(0, between(0, 4));
    const work = pick(service.work);

    await prisma.jobPost.create({
      data: {
        code: `DEMO-${randomBytes(4).toString("hex").toUpperCase()}`,
        title: `مطلوب ${service.title}: ${work}`,
        description:
          `أحتاج ${service.title} لـ${work}. ${pick(["الشغل مستعجل.", "يفضل من نفس المنطقة.", "أرجو ذكر السعر والمدة في العرض.", ""])}`.trim(),
        region: service.workMode === "ONLINE" ? "ONLINE" : anchor.region,
        workMode: service.workMode,
        isUrgent: chance(0.2),
        status: "OPEN",
        expiresAt: new Date(Date.now() + between(3, 30) * 86_400_000),
        authorId: pick(clientIds),
        categoryId,
        offers: {
          create: bidders.map((bidder) => {
            const priceMin = roundPrice(
              service.price[0] + random() * (service.price[1] - service.price[0]) * 0.7,
            );

            return {
              message: `مرحباً، أستطيع ${work} ${pick(["بجودة عالية", "خلال وقت قصير", "حسب المطلوب"])}.`,
              priceMin: String(priceMin),
              priceMax: String(chance(0.5) ? priceMin : roundPrice(priceMin * 1.3)),
              priceUnit: service.unit,
              providerId: bidder.id,
            };
          }),
        },
      },
    });
    created += 1;
  }

  return created;
}

/**
 * Past requests that several providers of one service quoted on, so price estimates have prices
 * from enough different providers. It has its own random sequence and runs last, so everything
 * created before it, which the search evaluation depends on, stays the same.
 */
async function createPastQuotes(
  providers: Array<{ id: string; skill: { name: string }; region: Region }>,
  clientIds: string[],
  categoryIdBySlug: Map<string, string>,
) {
  let state = 61_216;
  const rand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const choose = <T>(items: readonly T[]) => items[Math.floor(rand() * items.length)];
  let created = 0;
  // Everyone who lists the skill, as their main skill or an extra one.
  const listed = await prisma.profileSkill.findMany({
    where: { profile: { userId: { in: providers.map((provider) => provider.id) } } },
    select: { skill: { select: { name: true } }, profile: { select: { userId: true } } },
  });
  const byId = new Map(providers.map((provider) => [provider.id, provider]));

  for (const name of Object.keys(demoServices)) {
    const service = demoServices[name];
    const sameSkill = listed
      .filter((item) => item.skill.name === name)
      .map((item) => byId.get(item.profile.userId)!);
    const categoryId = categoryIdBySlug.get(skillCategorySlug(name) ?? "");

    if (sameSkill.length < 2 || !categoryId) {
      continue;
    }

    for (let job = 0; job < 4; job += 1) {
      const bidders = sameSkill.filter(() => rand() < 0.75);
      const anchor = choose(sameSkill);
      const work = choose(service.work);
      const askedAt = new Date(Date.now() - Math.floor(20 + rand() * 300) * 86_400_000);

      if (bidders.length === 0) {
        continue;
      }

      await prisma.jobPost.create({
        data: {
          code: `DEMO-${randomBytes(4).toString("hex").toUpperCase()}`,
          title: `مطلوب ${service.title}: ${work}`,
          description: `أحتاج ${service.title} لـ${work}. أرجو ذكر السعر.`,
          region: service.workMode === "ONLINE" ? "ONLINE" : anchor.region,
          workMode: service.workMode,
          // The client closed the request without hiring anyone.
          status: "CANCELLED",
          createdAt: askedAt,
          authorId: choose(clientIds),
          categoryId,
          offers: {
            create: bidders.map((bidder) => {
              const [low, high] = service.price;
              const priceMin = roundPrice(low + rand() * (high - low) * 0.8);

              return {
                message: `أستطيع ${work}.`,
                priceMin: String(priceMin),
                priceMax: String(rand() < 0.5 ? priceMin : roundPrice(priceMin * 1.25)),
                priceUnit: service.unit,
                status: "REJECTED" as const,
                createdAt: askedAt,
                providerId: bidder.id,
              };
            }),
          },
        },
      });
      created += 1;
    }
  }

  return created;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
