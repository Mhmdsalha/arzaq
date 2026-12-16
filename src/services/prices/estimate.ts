import type { PriceUnit, Region } from "@prisma/client";

/**
 * Price estimates from prices already in the database. Nothing here invents a number: every
 * figure is a percentile of stored prices, or one multiplied by a quantity the person wrote.
 */

export type PriceSample = {
  skill: string;
  unit: PriceUnit;
  region: Region;
  providerId: string;
  /** Shekels. A range counts as its middle. */
  amount: number;
  source: "offer" | "profile";
};

export type PriceQuestion = {
  skill: string;
  unit: PriceUnit | null;
  region: Region | null;
  /** How many units, only when the person gave the numbers. */
  quantity: number | null;
};

/** At least this many prices, from at least this many providers, or no estimate is shown. */
export const MIN_PRICES = 8;
export const MIN_PROVIDERS = 5;

export type PriceEstimate =
  | {
      status: "ok";
      skill: string;
      unit: PriceUnit;
      /** The region the prices come from, or null when every region was needed. */
      region: Region | null;
      widened: boolean;
      median: number;
      low: number;
      high: number;
      prices: number;
      providers: number;
      /** The range times the quantity, when one was given and the unit can be counted. */
      total: { quantity: number; median: number; low: number; high: number } | null;
    }
  | {
      status: "not_enough";
      skill: string;
      unit: PriceUnit | null;
      prices: number;
      providers: number;
    };

/** Linear interpolation between closest ranks, as Postgres percentile_cont does. */
export function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) {
    throw new Error("No values");
  }

  const position = (sorted.length - 1) * fraction;
  const below = Math.floor(position);
  const above = Math.ceil(position);

  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

/** Rounded to whole shekels below 100 and to 5 above, the way prices are quoted. */
export function roundShekels(value: number): number {
  return value < 100 ? Math.round(value) : Math.round(value / 5) * 5;
}

/** Units that can be multiplied by a count. A visit or a project is one price. */
const COUNTABLE: ReadonlySet<PriceUnit> = new Set(["METER", "HOUR", "DAY"]);

/** The unit most prices for the skill use, to answer a question that names none. */
export function commonUnit(samples: PriceSample[], skill: string): PriceUnit | null {
  const counts = new Map<PriceUnit, number>();

  for (const sample of samples) {
    if (sample.skill === skill) {
      counts.set(sample.unit, (counts.get(sample.unit) ?? 0) + 1);
    }
  }

  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function estimatePrice(samples: PriceSample[], question: PriceQuestion): PriceEstimate {
  const unit = question.unit ?? commonUnit(samples, question.skill);
  const sameService = samples.filter(
    (sample) => sample.skill === question.skill && sample.unit === unit,
  );
  const scopes: Array<{ region: Region | null; widened: boolean }> = question.region
    ? [
        { region: question.region, widened: false },
        { region: null, widened: true },
      ]
    : [{ region: null, widened: false }];

  for (const scope of scopes) {
    const used = scope.region
      ? sameService.filter((sample) => sample.region === scope.region)
      : sameService;
    const providers = new Set(used.map((sample) => sample.providerId)).size;

    if (unit && used.length >= MIN_PRICES && providers >= MIN_PROVIDERS) {
      const sorted = used.map((sample) => sample.amount).sort((a, b) => a - b);
      const median = percentile(sorted, 0.5);
      const low = percentile(sorted, 0.25);
      const high = percentile(sorted, 0.75);
      const quantity = question.quantity;
      const shown = {
        median: roundShekels(median),
        low: roundShekels(low),
        high: roundShekels(high),
      };
      // The total is the shown price times the quantity, so the sum on screen checks out.
      const times = (value: number) => Math.round(value * (quantity ?? 0));

      return {
        status: "ok",
        skill: question.skill,
        unit,
        region: scope.region,
        widened: scope.widened,
        ...shown,
        prices: used.length,
        providers,
        total:
          quantity && quantity > 0 && COUNTABLE.has(unit)
            ? {
                quantity,
                median: times(shown.median),
                low: times(shown.low),
                high: times(shown.high),
              }
            : null,
      };
    }
  }

  return {
    status: "not_enough",
    skill: question.skill,
    unit,
    prices: sameService.length,
    providers: new Set(sameService.map((sample) => sample.providerId)).size,
  };
}
