import { z } from "zod";

import { priceUnitValues } from "@/constants/prices";

const MAX_PRICE = 1_000_000;

const amount = z
  .string()
  .trim()
  .refine((value) => value === "" || /^\d{1,7}(\.\d{1,2})?$/.test(value), {
    message: "اكتب السعر بالأرقام، مثل 50 أو 12.5",
  });

/** Form fields for a price range. Empty strings mean "not given". */
export const priceRangeFields = {
  priceMin: amount,
  priceMax: amount,
  priceUnit: z.union([z.enum(priceUnitValues), z.literal("")]),
};

type PriceRangeInput = {
  priceMin: string;
  priceMax: string;
  priceUnit: (typeof priceUnitValues)[number] | "";
};

/** A price is optional, but when given it needs a starting amount and a unit. */
export function checkPriceRange(value: PriceRangeInput, ctx: z.RefinementCtx) {
  const hasAny = value.priceMin !== "" || value.priceMax !== "" || value.priceUnit !== "";

  if (!hasAny) {
    return;
  }

  if (value.priceMin === "") {
    ctx.addIssue({ code: "custom", path: ["priceMin"], message: "اكتب السعر الذي تبدأ منه" });
  }

  if (value.priceUnit === "") {
    ctx.addIssue({
      code: "custom",
      path: ["priceUnit"],
      message: "اختر وحدة السعر: زيارة، ساعة، يوم، متر أو مشروع",
    });
  }

  const min = Number(value.priceMin);
  const max = value.priceMax === "" ? min : Number(value.priceMax);

  if (max < min) {
    ctx.addIssue({
      code: "custom",
      path: ["priceMax"],
      message: "السعر الأعلى يجب ألا يقل عن السعر الأدنى",
    });
  }

  if (max > MAX_PRICE) {
    ctx.addIssue({ code: "custom", path: ["priceMax"], message: "السعر أكبر من المسموح" });
  }
}

/** Database values for a checked range. A missing upper bound means a fixed price. */
export function priceRangeData(value: PriceRangeInput) {
  if (value.priceMin === "" || value.priceUnit === "") {
    return { priceMin: null, priceMax: null, priceUnit: null };
  }

  return {
    priceMin: value.priceMin,
    priceMax: value.priceMax === "" ? value.priceMin : value.priceMax,
    priceUnit: value.priceUnit,
  };
}
