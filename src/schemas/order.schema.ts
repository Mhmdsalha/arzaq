import { z } from "zod";

export const createOrderSchema = z.object({
  listingId: z.string().trim().min(1, "المنتج غير صحيح"),
  quantity: z.coerce
    .number()
    .int("الكمية يجب أن تكون رقماً صحيحاً")
    .min(1, "الكمية يجب أن تكون 1 على الأقل")
    .max(99, "الكمية المطلوبة كبيرة جداً"),
  note: z.string().trim().max(1000, "الملاحظة لا تتجاوز 1000 حرف").optional().default(""),
  contactMethod: z.enum(["WHATSAPP", "PLATFORM"], {
    message: "يجب اختيار طريقة التواصل",
  }),
  address: z.string().trim().max(300, "العنوان لا يتجاوز 300 حرف").optional().default(""),
});

export const updateOrderStatusSchema = z.object({
  orderId: z.string().trim().min(1, "الطلب غير صحيح"),
  status: z.enum(["CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"], {
    message: "حالة الطلب غير صحيحة",
  }),
});

export const cancelOrderSchema = z.object({
  orderId: z.string().trim().min(1, "الطلب غير صحيح"),
});

export const disputeOrderSchema = z.object({
  orderId: z.string().trim().min(1, "الطلب غير صحيح"),
  reason: z
    .string()
    .trim()
    .min(10, "اشرح المشكلة بما لا يقل عن 10 أحرف")
    .max(500, "السبب لا يتجاوز 500 حرف"),
  evidence: z.array(z.string().trim().min(1)).max(3, "3 صور على الأكثر").default([]),
});

export const respondToDisputeSchema = z.object({
  orderId: z.string().trim().min(1, "الطلب غير صحيح"),
  response: z
    .string()
    .trim()
    .min(10, "اشرح موقفك بما لا يقل عن 10 أحرف")
    .max(1000, "الرد لا يتجاوز 1000 حرف"),
  evidence: z.array(z.string().trim().min(1)).max(3, "3 صور على الأكثر").default([]),
});

export type RespondToDisputeInput = z.input<typeof respondToDisputeSchema>;
export type DisputeOrderInput = z.input<typeof disputeOrderSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
