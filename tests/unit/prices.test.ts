import { describe, expect, it } from "vitest";

import { priceQuestionSchema, quantityIsFromQuestion } from "@/services/ai/price-question";
import {
  commonUnit,
  estimatePrice,
  percentile,
  type PriceSample,
  roundShekels,
} from "@/services/prices/estimate";
import { attributeSkill } from "@/services/prices/samples";

function samples(amounts: number[], overrides: Partial<PriceSample> = {}): PriceSample[] {
  return amounts.map((amount, index) => ({
    skill: "تبليط",
    unit: "METER",
    region: "KHAN_YOUNIS",
    providerId: `p${index % 5}`,
    amount,
    source: "offer",
    ...overrides,
  }));
}

describe("price statistics", () => {
  it("interpolates percentiles like Postgres percentile_cont", () => {
    const sorted = [20, 22, 24, 26, 28, 30, 32, 34];

    expect(percentile(sorted, 0.5)).toBe(27);
    expect(percentile(sorted, 0.25)).toBe(23.5);
    expect(percentile(sorted, 0.75)).toBe(30.5);
    expect(percentile([40], 0.5)).toBe(40);
  });

  it("rounds like quoted prices", () => {
    expect(roundShekels(23.5)).toBe(24);
    expect(roundShekels(347)).toBe(345);
  });

  it("is not moved by one extreme price, as an average would be", () => {
    const usual = estimatePrice(samples([20, 22, 24, 26, 28, 30, 32, 34]), {
      skill: "تبليط",
      unit: "METER",
      region: null,
      quantity: null,
    });
    const withOutlier = estimatePrice(samples([20, 22, 24, 26, 28, 30, 32, 3_000]), {
      skill: "تبليط",
      unit: "METER",
      region: null,
      quantity: null,
    });

    expect(usual).toMatchObject({ median: 27 });
    expect(withOutlier).toMatchObject({ median: 27 });
  });
});

describe("price estimate rules", () => {
  const question = { skill: "تبليط", unit: null, region: null, quantity: null };

  it("needs 8 prices from 5 providers", () => {
    expect(estimatePrice(samples([1, 2, 3, 4, 5, 6, 7]), question).status).toBe("not_enough");
    // Eight prices, but from four providers only.
    const fourProviders = samples([1, 2, 3, 4, 5, 6, 7, 8]).map((sample, index) => ({
      ...sample,
      providerId: `p${index % 4}`,
    }));
    expect(estimatePrice(fourProviders, question)).toMatchObject({
      status: "not_enough",
      prices: 8,
      providers: 4,
    });
    expect(estimatePrice(samples([1, 2, 3, 4, 5, 6, 7, 8]), question).status).toBe("ok");
  });

  it("widens to every region when the asked one has too few prices", () => {
    const mixed = [...samples([20, 22, 24, 26, 28]), ...samples([30, 32, 34], { region: "RAFAH" })];

    expect(estimatePrice(mixed, { ...question, region: "KHAN_YOUNIS" })).toMatchObject({
      status: "ok",
      region: null,
      widened: true,
      prices: 8,
    });
    expect(
      estimatePrice(samples([20, 22, 24, 26, 28, 30, 32, 34]), {
        ...question,
        region: "KHAN_YOUNIS",
      }),
    ).toMatchObject({ region: "KHAN_YOUNIS", widened: false });
  });

  it("multiplies the shown prices by the quantity, only for countable units", () => {
    const tiling = estimatePrice(samples([20, 22, 24, 26, 28, 30, 32, 34]), {
      ...question,
      quantity: 16,
    });
    expect(tiling).toMatchObject({ total: { quantity: 16, median: 432, low: 384, high: 496 } });

    const visit = estimatePrice(samples([50, 60, 70, 80, 90, 100, 110, 120], { unit: "VISIT" }), {
      ...question,
      quantity: 3,
    });
    expect(visit).toMatchObject({ status: "ok", total: null });
  });

  it("answers in the unit most prices use", () => {
    const set = [...samples([1, 2, 3]), ...samples([1], { unit: "PROJECT" })];

    expect(commonUnit(set, "تبليط")).toBe("METER");
    expect(commonUnit(set, "سباكة")).toBeNull();
  });
});

describe("reading a price question", () => {
  it("accepts a quantity only from the person's own numbers", () => {
    expect(quantityIsFromQuestion(16, "تبليط غرفة 4×4")).toBe(true);
    expect(quantityIsFromQuestion(20, "دهان غرفة 4 في 5")).toBe(true);
    expect(quantityIsFromQuestion(10, "١٠ ساعات رياضيات")).toBe(true);
    expect(quantityIsFromQuestion(20, "تبليط غرفة 4×4")).toBe(false);
    expect(quantityIsFromQuestion(12, "كم سعر البلاط")).toBe(false);
    expect(quantityIsFromQuestion(null, "كم سعر البلاط")).toBe(true);
  });

  it("has no field where the model could put a price", () => {
    expect(Object.keys(priceQuestionSchema.shape)).toEqual(["skill", "unit", "quantity"]);
    expect(
      priceQuestionSchema.parse({ skill: "تبليط", unit: "METER", quantity: 16, price: 999 }),
    ).toEqual({
      skill: "تبليط",
      unit: "METER",
      quantity: 16,
    });
  });

  it("tells which of a provider's skills a job was for", () => {
    expect(attributeSkill("مطلوب فني سباكة لتصليح تسريب", ["سباكة", "حدادة"])).toBe("سباكة");
    expect(attributeSkill("شغل في البيت", ["سباكة"])).toBe("سباكة");
    expect(attributeSkill("شغل في البيت", ["سباكة", "حدادة"])).toBeNull();
  });
});
