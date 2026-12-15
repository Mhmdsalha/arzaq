import { describe, expect, it } from "vitest";
import { z } from "zod";

import { formatPriceRange } from "@/constants/prices";
import { formatWorkingHours, isWithinWorkingHours, parseWorkingHours } from "@/lib/working-hours";
import { checkPriceRange, priceRangeData, priceRangeFields } from "@/schemas/price.schema";

const priceSchema = z.object(priceRangeFields).superRefine(checkPriceRange);
const price = (priceMin: string, priceMax: string, priceUnit: string) =>
  priceSchema.safeParse({ priceMin, priceMax, priceUnit });

describe("price ranges", () => {
  it("accepts no price, a fixed price and a range", () => {
    expect(price("", "", "").success).toBe(true);
    expect(price("50", "", "VISIT").success).toBe(true);
    expect(price("50", "80.5", "HOUR").success).toBe(true);
  });

  it("needs a starting amount and a unit once anything is given", () => {
    expect(price("50", "", "").success).toBe(false);
    expect(price("", "80", "HOUR").success).toBe(false);
    expect(price("", "", "HOUR").success).toBe(false);
  });

  it("rejects text, negative numbers, a backwards range and absurd amounts", () => {
    expect(price("خمسين", "", "VISIT").success).toBe(false);
    expect(price("-5", "", "VISIT").success).toBe(false);
    expect(price("80", "50", "VISIT").success).toBe(false);
    expect(price("50", "2000000", "VISIT").success).toBe(false);
  });

  it("stores a missing upper bound as a fixed price", () => {
    expect(priceRangeData({ priceMin: "50", priceMax: "", priceUnit: "VISIT" })).toEqual({
      priceMin: "50",
      priceMax: "50",
      priceUnit: "VISIT",
    });
    expect(priceRangeData({ priceMin: "", priceMax: "", priceUnit: "" })).toEqual({
      priceMin: null,
      priceMax: null,
      priceUnit: null,
    });
  });

  it("formats for people", () => {
    expect(formatPriceRange({ min: 50, max: 50, unit: "VISIT" })).toBe("50 ₪ للزيارة");
    expect(formatPriceRange({ min: 12.5, max: 80, unit: "HOUR" })).toBe(
      "\u206612.5–80\u2069 ₪ للساعة",
    );
  });
});

describe("working hours", () => {
  const weekdays = { days: [4, 0, 1, 2, 3], from: "08:00", to: "17:00" };

  it("reads stored hours and ignores anything malformed", () => {
    expect(parseWorkingHours(weekdays)?.days).toEqual([0, 1, 2, 3, 4]);
    expect(parseWorkingHours({ days: [], from: "08:00", to: "17:00" })).toBeNull();
    expect(parseWorkingHours({ days: [1], from: "17:00", to: "08:00" })).toBeNull();
    expect(parseWorkingHours({ days: [9], from: "08:00", to: "17:00" })).toBeNull();
    expect(parseWorkingHours("كل يوم")).toBeNull();
    expect(parseWorkingHours(null)).toBeNull();
  });

  it("formats a run of days as a range", () => {
    expect(formatWorkingHours(weekdays)).toBe("الأحد إلى الخميس · \u206608:00–17:00\u2069");
    expect(formatWorkingHours({ days: [5, 6], from: "10:00", to: "14:00" })).toBe(
      "الجمعة، السبت · \u206610:00–14:00\u2069",
    );
    expect(formatWorkingHours({ ...weekdays, days: [0, 1, 2, 3, 4, 5, 6] })).toContain("كل يوم");
  });

  it("checks the time in Gaza, not on the server", () => {
    const hours = parseWorkingHours(weekdays)!;

    // Sunday 2026-12-13, 06:30 UTC is 08:30 in Gaza (UTC+2 in winter).
    expect(isWithinWorkingHours(hours, new Date("2026-12-13T06:30:00Z"))).toBe(true);
    // 05:30 UTC is 07:30 in Gaza: not started yet.
    expect(isWithinWorkingHours(hours, new Date("2026-12-13T05:30:00Z"))).toBe(false);
    // Friday.
    expect(isWithinWorkingHours(hours, new Date("2026-12-18T09:00:00Z"))).toBe(false);
  });
});
