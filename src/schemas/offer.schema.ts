import { z } from "zod";

import { checkPriceRange, priceRangeFields } from "@/schemas/price.schema";

const offerFields = {
  message: z
    .string()
    .trim()
    .min(20, "رسالة العرض مطلوبة ولا تقل عن 20 حرفاً")
    .max(1000, "رسالة العرض لا تتجاوز 1000 حرف"),
  ...priceRangeFields,
  duration: z.string().trim().max(50, "مدة التسليم لا تتجاوز 50 حرفاً"),
};

export const createOfferSchema = z
  .object({ jobPostId: z.string().trim().min(1, "الطلب غير صحيح"), ...offerFields })
  .superRefine(checkPriceRange);

export const updateOfferSchema = z.object(offerFields).superRefine(checkPriceRange);

export type CreateOfferInput = z.infer<typeof createOfferSchema>;
export type UpdateOfferInput = z.infer<typeof updateOfferSchema>;
