import type { PriceUnit } from "@prisma/client";

export const priceUnitValues = [
  "VISIT",
  "HOUR",
  "DAY",
  "METER",
  "PROJECT",
] as const satisfies readonly PriceUnit[];

export const priceUnitLabels: Record<PriceUnit, string> = {
  VISIT: "للزيارة",
  HOUR: "للساعة",
  DAY: "لليوم",
  METER: "للمتر",
  PROJECT: "للمشروع",
};

export type PriceRange = {
  min: number;
  max: number;
  unit: PriceUnit;
};

const amountFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

// Keeps "50–80" in reading order inside Arabic text; otherwise it shows as "80–50".
const LTR_ISOLATE = "\u2066";
const END_ISOLATE = "\u2069";

/** "50 ₪ للزيارة" or "50–80 ₪ للساعة". */
export function formatPriceRange(range: PriceRange) {
  const amount =
    range.min === range.max
      ? amountFormat.format(range.min)
      : `${LTR_ISOLATE}${amountFormat.format(range.min)}–${amountFormat.format(range.max)}${END_ISOLATE}`;

  return `${amount} ₪ ${priceUnitLabels[range.unit]}`;
}

/** Reads the three database columns. Returns null unless all three are set. */
export function toPriceRange(row: {
  priceMin: { toNumber(): number } | null;
  priceMax: { toNumber(): number } | null;
  priceUnit: PriceUnit | null;
}): PriceRange | null {
  if (row.priceMin === null || row.priceMax === null || row.priceUnit === null) {
    return null;
  }

  return { min: row.priceMin.toNumber(), max: row.priceMax.toNumber(), unit: row.priceUnit };
}
