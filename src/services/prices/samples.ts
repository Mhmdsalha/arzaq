import { prisma } from "@/lib/prisma";
import type { PriceSample } from "@/services/prices/estimate";
import { skillsInText } from "@/services/search/query";

/**
 * Every usable price in the database, with the service it was for:
 * - every offer with a price sent in the last year: agreed prices on finished jobs, and what
 *   providers asked on others,
 * - the starting price on each provider's profile.
 *
 * A job is linked to a category, not a skill, so its service is read from its title and
 * description with the search vocabulary, among the skills of the provider who did it. A price
 * whose service cannot be told apart is left out rather than guessed.
 */

const CACHE_MS = 10 * 60_000;
const OFFER_WINDOW_DAYS = 365;

/** The one skill a text points to among the provider's skills, or their only skill. */
export function attributeSkill(text: string, providerSkills: string[]): string | null {
  const named = skillsInText(text).filter((skill) => providerSkills.includes(skill));

  if (named.length === 1) {
    return named[0];
  }

  return named.length === 0 && providerSkills.length === 1 ? providerSkills[0] : null;
}

function middle(min: unknown, max: unknown): number | null {
  const low = Number(min);
  const high = max === null || max === undefined ? low : Number(max);

  return Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low
    ? (low + high) / 2
    : null;
}

export async function loadPriceSamples(now = new Date()): Promise<PriceSample[]> {
  const since = new Date(now.getTime() - OFFER_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const skillsOf = {
    profile: { select: { skills: { select: { skill: { select: { name: true } } } } } },
  };

  const [offers, profiles] = await Promise.all([
    prisma.offer.findMany({
      where: {
        status: { not: "WITHDRAWN" },
        priceMin: { not: null },
        priceUnit: { not: null },
        // The job's date, which is when the price was asked for.
        jobPost: { deletedAt: null, createdAt: { gte: since } },
        provider: { deletedAt: null, isBanned: false },
      },
      select: {
        priceMin: true,
        priceMax: true,
        priceUnit: true,
        providerId: true,
        jobPost: { select: { title: true, description: true, region: true } },
        provider: { select: skillsOf },
      },
    }),
    prisma.profile.findMany({
      where: {
        priceMin: { not: null },
        priceUnit: { not: null },
        user: { accountType: "PROVIDER", deletedAt: null, isBanned: false, isVerified: true },
      },
      select: {
        userId: true,
        title: true,
        region: true,
        priceMin: true,
        priceMax: true,
        priceUnit: true,
        skills: { select: { skill: { select: { name: true } } } },
      },
    }),
  ]);

  const samples: PriceSample[] = [];

  for (const offer of offers) {
    const skills = offer.provider.profile?.skills.map((item) => item.skill.name) ?? [];
    const skill = attributeSkill(`${offer.jobPost.title}\n${offer.jobPost.description}`, skills);
    const amount = middle(offer.priceMin, offer.priceMax);

    if (skill && amount && offer.priceUnit) {
      samples.push({
        skill,
        unit: offer.priceUnit,
        region: offer.jobPost.region,
        providerId: offer.providerId,
        amount,
        source: "offer",
      });
    }
  }

  for (const profile of profiles) {
    const skills = profile.skills.map((item) => item.skill.name);
    const skill = attributeSkill(profile.title ?? "", skills);
    const amount = middle(profile.priceMin, profile.priceMax);

    if (skill && amount && profile.priceUnit) {
      samples.push({
        skill,
        unit: profile.priceUnit,
        region: profile.region,
        providerId: profile.userId,
        amount,
        source: "profile",
      });
    }
  }

  return samples;
}

let cached: { at: number; samples: Promise<PriceSample[]> } | null = null;

/** The samples, reloaded at most every ten minutes. */
export function getPriceSamples(): Promise<PriceSample[]> {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const samples = loadPriceSamples();
    cached = { at: Date.now(), samples };
    samples.catch(() => {
      cached = null;
    });
  }

  return cached.samples;
}

export function resetPriceSamples() {
  cached = null;
}
