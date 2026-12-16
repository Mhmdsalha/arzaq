import type { Region, WorkMode } from "@prisma/client";

import { regionLabels } from "@/constants/regions";
import { isWithinWorkingHours, type WorkingHours } from "@/lib/working-hours";
import { type ParsedQuery, wordMatches } from "@/services/search/query";

/**
 * Ranks providers for a search. No database or AI here: the inputs are a parsed query, each
 * provider's facts and, when the AI answered, the similarity of meaning.
 */

export type RankedFacts = {
  id: string;
  region: Region;
  serviceAreas: Region[];
  workMode: WorkMode;
  isAvailable: boolean;
  hours: WorkingHours | null;
  rating: number;
  reviews: number;
  /** Catalog skills plus the skills the provider's title points to. */
  skills: ReadonlySet<string>;
  /** Stemmed words from the name, title, skills and bio. */
  words: ReadonlySet<string>;
};

export type Weights = {
  relevance: number;
  rating: number;
  region: number;
  response: number;
  available: number;
};

/** From the plan. The weights add up to 1. */
export const DEFAULT_WEIGHTS: Weights = {
  relevance: 0.55,
  rating: 0.15,
  region: 0.15,
  response: 0.1,
  available: 0.05,
};

/** «ضروري» moves weight from rating and reply speed to being available now. */
export const URGENT_WEIGHTS: Weights = {
  relevance: 0.55,
  rating: 0.1,
  region: 0.15,
  response: 0.05,
  available: 0.15,
};

/** How many providers come out of the merge of the two lists, as the plan says. */
export const CANDIDATES = 20;
/** RRF constant. Small, because the lists are short and rank 1 should count for much more. */
const RRF_K = 10;
/** Below this similarity a provider is not a match by meaning, however the others score. */
export const MIN_SIMILARITY = 0.6;
/** Reviews a rating needs before it weighs as much as the site average. */
const RATING_PRIOR_WEIGHT = 5;

/** Keyword match, 0 to 1: a matching skill counts most; leftover words add the rest. */
export function keywordScore(query: ParsedQuery, provider: RankedFacts): number {
  const found = query.terms.filter((term) =>
    [...provider.words].some((word) => wordMatches(word, term) || wordMatches(term, word)),
  ).length;
  const termShare = query.terms.length > 0 ? found / query.terms.length : 0;

  if (query.skills.length === 0) {
    return termShare;
  }

  const hasSkill = query.skills.some((skill) => provider.skills.has(skill));

  return hasSkill ? 0.75 + 0.25 * termShare : 0.4 * termShare;
}

/** Ranks from 1, ties share the better rank. Entries with score <= 0 are left out. */
function ranks(scores: Map<string, number>): Map<string, number> {
  const sorted = [...scores].filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1]);
  const result = new Map<string, number>();
  let rank = 0;
  let previous = Number.NaN;

  sorted.forEach(([id, score], index) => {
    if (score !== previous) {
      rank = index + 1;
      previous = score;
    }

    result.set(id, rank);
  });

  return result;
}

/**
 * Reciprocal Rank Fusion of the keyword and meaning lists, scaled so first place in every list
 * scores 1. Returns the best CANDIDATES.
 */
export function fuse(
  keyword: Map<string, number>,
  meaning: Map<string, number> | null,
): Map<string, number> {
  const lists = [ranks(keyword), ...(meaning ? [ranks(meaning)] : [])];
  const best = lists.length / (RRF_K + 1);
  const fused = new Map<string, number>();

  for (const list of lists) {
    for (const [id, rank] of list) {
      fused.set(id, (fused.get(id) ?? 0) + 1 / (RRF_K + rank) / best);
    }
  }

  return new Map([...fused].sort((a, b) => b[1] - a[1]).slice(0, CANDIDATES));
}

/** Bayesian average on 0..1, so one five-star review does not beat 40 reviews at 4.8. */
export function ratingScore(rating: number, reviews: number, siteAverage: number): number {
  const prior = RATING_PRIOR_WEIGHT;
  const average = (prior * siteAverage + rating * reviews) / (prior + reviews);

  return Math.min(Math.max((average - 1) / 4, 0), 1);
}

export type Place = { regions: Region[]; online: boolean };

/** 1 in the region, 0.8 when it is one of the provider's service areas, 0.5 when none was asked. */
export function regionScore(place: Place, provider: RankedFacts): number {
  if (place.online) {
    return provider.workMode === "FIELD" ? 0 : 1;
  }

  if (place.regions.length === 0) {
    return 0.5;
  }

  if (place.regions.includes(provider.region)) {
    return 1;
  }

  return place.regions.some((region) => provider.serviceAreas.includes(region)) ? 0.8 : 0;
}

/** 1 inside working hours, 0.5 when no hours were given, 0 when the provider is away. */
export function availableScore(provider: RankedFacts, now: Date): number {
  if (!provider.isAvailable) {
    return 0;
  }

  if (!provider.hours) {
    return 0.5;
  }

  return isWithinWorkingHours(provider.hours, now) ? 1 : 0.2;
}

export type RankInput = {
  query: ParsedQuery;
  place: Place;
  providers: RankedFacts[];
  /** Similarity of meaning per provider id, or null when the AI was not used. */
  similarity: Map<string, number> | null;
  siteAverage: number;
  now: Date;
};

export type RankedResult = { id: string; score: number; reasons: string[] };

export function rankProviders(input: RankInput): RankedResult[] {
  const { query, place, providers, similarity, siteAverage, now } = input;
  const weights = query.urgent ? URGENT_WEIGHTS : DEFAULT_WEIGHTS;
  const asksForSomething = query.skills.length > 0 || query.terms.length > 0;
  const byId = new Map(providers.map((provider) => [provider.id, provider]));

  let relevance: Map<string, number>;
  let byMeaning = new Set<string>();

  if (asksForSomething) {
    const keyword = new Map(providers.map((p) => [p.id, keywordScore(query, p)]));
    const meaning = similarity
      ? new Map([...similarity].filter(([, value]) => value >= MIN_SIMILARITY))
      : null;
    relevance = fuse(keyword, meaning);
    byMeaning = new Set(meaning?.keys() ?? []);
  } else {
    // Only a place or «ضروري»: everyone in that place is equally relevant.
    const inPlace = providers.filter(
      (p) => regionScore(place, p) > 0.5 || place.regions.length === 0,
    );
    relevance = new Map(inPlace.map((p) => [p.id, 1]));
  }

  return [...relevance]
    .map(([id, relevant]) => {
      const provider = byId.get(id)!;
      const rating = ratingScore(provider.rating, provider.reviews, siteAverage);
      const region = regionScore(place, provider);
      const available = availableScore(provider, now);
      // No provider has reply-time data yet, so every one gets the same neutral value.
      const response = 0.5;
      const score =
        weights.relevance * relevant +
        weights.rating * rating +
        weights.region * region +
        weights.response * response +
        weights.available * available;

      return { id, score, reasons: explain(query, place, provider, available, byMeaning.has(id)) };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** Reasons shown on the card, only from facts that were actually used. */
function explain(
  query: ParsedQuery,
  place: Place,
  provider: RankedFacts,
  available: number,
  closeInMeaning: boolean,
) {
  const reasons: string[] = [];
  const skill = query.skills.find((name) => provider.skills.has(name));

  if (skill) {
    reasons.push(`يطابق: ${skill}`);
  } else if (closeInMeaning) {
    reasons.push("قريب من طلبك");
  }

  if (place.online && provider.workMode !== "FIELD") {
    reasons.push("يعمل عن بعد");
  } else if (place.regions.includes(provider.region)) {
    reasons.push(`في ${regionLabels[provider.region]}`);
  } else {
    const served = place.regions.find((region) => provider.serviceAreas.includes(region));

    if (served) {
      reasons.push(`يخدم ${regionLabels[served]}`);
    }
  }

  if (provider.reviews >= 3) {
    // Arabic counts: 3 to 10 take the plural, 11 and up the singular.
    const noun = provider.reviews <= 10 ? "مراجعات" : "مراجعة";
    reasons.push(`تقييم ${provider.rating.toFixed(1)} من ${provider.reviews} ${noun}`);
  }

  if (available === 1) {
    reasons.push("متاح الآن");
  }

  return reasons;
}
