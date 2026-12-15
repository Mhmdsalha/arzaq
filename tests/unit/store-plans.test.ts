import { describe, expect, it } from "vitest";

import {
  canPurchaseStorePlan,
  getEffectiveStorePlan,
  getNextStorePlanExpiry,
} from "@/constants/store-plans";
import { getAvailablePaymentMethods } from "@/lib/payment-details";

const now = new Date("2026-06-15T12:00:00Z");
const inDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
const plan = (storePlan: "GAZA" | "MAJDAL" | "QUDS", storePlanExpiresAt: Date | null) => ({
  storePlan,
  storePlanExpiresAt,
});

describe("store plans", () => {
  it("falls back to the free plan when the paid period ends", () => {
    expect(getEffectiveStorePlan(plan("QUDS", inDays(1)), now)).toBe("QUDS");
    expect(getEffectiveStorePlan(plan("QUDS", now), now)).toBe("GAZA");
  });

  it("keeps plans that were granted without an end date", () => {
    expect(getEffectiveStorePlan(plan("MAJDAL", null), now)).toBe("MAJDAL");
  });

  it("adds a renewal to the remaining days", () => {
    expect(getNextStorePlanExpiry(plan("MAJDAL", inDays(10)), "MAJDAL", now)).toEqual(inDays(40));
  });

  it("starts a new period after expiry or on a plan change", () => {
    expect(getNextStorePlanExpiry(plan("MAJDAL", inDays(-10)), "MAJDAL", now)).toEqual(inDays(30));
    expect(getNextStorePlanExpiry(plan("MAJDAL", inDays(10)), "QUDS", now)).toEqual(inDays(30));
  });

  it("allows upgrades and renewals only", () => {
    expect(canPurchaseStorePlan(plan("GAZA", null), "MAJDAL", now)).toBe(true);
    expect(canPurchaseStorePlan(plan("MAJDAL", inDays(3)), "MAJDAL", now)).toBe(true);
    expect(canPurchaseStorePlan(plan("MAJDAL", null), "MAJDAL", now)).toBe(false);
    expect(canPurchaseStorePlan(plan("QUDS", inDays(3)), "MAJDAL", now)).toBe(false);
    expect(canPurchaseStorePlan(plan("QUDS", inDays(3)), "GAZA", now)).toBe(false);
  });

  it("offers only payment methods that have account details", () => {
    expect(getAvailablePaymentMethods().map(({ method }) => method)).toEqual(["PAYPAL"]);
  });
});
