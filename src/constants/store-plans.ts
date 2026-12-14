import type { StorePlan } from "@prisma/client";

export type StorePlanConfig = {
  label: string;
  tagline: string;
  description: string;
  priceIls: number;
  listingLimit: number;
  recommended?: boolean;
};

export const storePlanOrder = ["GAZA", "MAJDAL", "QUDS"] as const satisfies readonly StorePlan[];

export const storePlans: Record<StorePlan, StorePlanConfig> = {
  GAZA: {
    label: "غزة",
    tagline: "للبداية الهادئة",
    description: "مناسبة للتجربة الأولى ونشر عدد محدود من الخدمات أو المنتجات.",
    priceIls: 0,
    listingLimit: 5,
  },
  MAJDAL: {
    label: "المجدل",
    tagline: "للمتاجر النشطة",
    description: "مساحة أكبر لعرض خدماتك ومنتجاتك بشكل احترافي.",
    priceIls: 15,
    listingLimit: 15,
    recommended: true,
  },
  QUDS: {
    label: "القدس",
    tagline: "للبائعين المحترفين",
    description: "لمن يريد بناء متجر واسع داخل أرزاق.",
    priceIls: 30,
    listingLimit: 30,
  },
};

export function getStorePlanConfig(plan: StorePlan): StorePlanConfig {
  return storePlans[plan] ?? storePlans.GAZA;
}

export function getStorePlanLimit(plan: StorePlan): number {
  return getStorePlanConfig(plan).listingLimit;
}

export function hasHigherStorePlan(currentPlan: StorePlan, targetPlan: StorePlan): boolean {
  return getStorePlanLimit(targetPlan) > getStorePlanLimit(currentPlan);
}

/** A payment activates a plan for this many days. */
export const STORE_PLAN_DURATION_DAYS = 30;

export type StorePlanSubscription = {
  storePlan: StorePlan;
  storePlanExpiresAt: Date | null;
};

/** The plan that applies now: an expired paid plan falls back to the free one. */
export function getEffectiveStorePlan(
  { storePlan, storePlanExpiresAt }: StorePlanSubscription,
  now = new Date(),
): StorePlan {
  return storePlanExpiresAt && storePlanExpiresAt <= now ? "GAZA" : storePlan;
}

/** Renewing the current plan adds to the remaining days. Changing plan starts a new period. */
export function getNextStorePlanExpiry(
  current: StorePlanSubscription,
  targetPlan: StorePlan,
  now = new Date(),
): Date {
  const isRenewal =
    getEffectiveStorePlan(current, now) === targetPlan && current.storePlanExpiresAt !== null;
  const start = isRenewal ? current.storePlanExpiresAt! : now;

  return new Date(start.getTime() + STORE_PLAN_DURATION_DAYS * 24 * 60 * 60 * 1000);
}

/** A higher plan can be bought, and the current plan can be renewed when it has an end date. */
export function canPurchaseStorePlan(
  current: StorePlanSubscription,
  targetPlan: StorePlan,
  now = new Date(),
): boolean {
  if (getStorePlanConfig(targetPlan).priceIls <= 0) {
    return false;
  }

  const currentPlan = getEffectiveStorePlan(current, now);

  return (
    hasHigherStorePlan(currentPlan, targetPlan) ||
    (currentPlan === targetPlan && current.storePlanExpiresAt !== null)
  );
}

export function formatStorePlanPrice(priceIls: number): string {
  return priceIls === 0 ? "مجانية" : `${priceIls} شيكل / شهر`;
}
