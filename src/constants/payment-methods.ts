import type { StorePlanPaymentMethod } from "@prisma/client";

export type PaymentMethodConfig = {
  label: string;
  description: string;
  note: string;
};

export const paymentMethodOrder = [
  "BANK_OF_PALESTINE",
  "PAYPAL",
  "JAWAL_PAY",
] as const satisfies readonly StorePlanPaymentMethod[];

/** Display text only. Account numbers come from the environment, see payment-details.ts. */
export const paymentMethods: Record<StorePlanPaymentMethod, PaymentMethodConfig> = {
  BANK_OF_PALESTINE: {
    label: "بنك فلسطين",
    description: "حوّل قيمة الباقة إلى حساب أرزاق البنكي ثم ارفع إشعار الدفع.",
    note: "بعد التحويل، ارفع صورة واضحة لإشعار الدفع يظهر فيها المبلغ والتاريخ.",
  },
  PAYPAL: {
    label: "محفظة PayPal",
    description: "أرسل المبلغ إلى محفظة أرزاق ثم أرفق لقطة شاشة من عملية الدفع.",
    note: "تأكد أن لقطة الشاشة تحتوي على رقم العملية أو البريد المرسل منه.",
  },
  JAWAL_PAY: {
    label: "محفظة جوال Pay",
    description: "حوّل المبلغ عبر جوال Pay ثم ارفع صورة الإشعار للمراجعة.",
    note: "يفضل إضافة رقم العملية في نموذج الدفع لتسريع المراجعة.",
  },
};
