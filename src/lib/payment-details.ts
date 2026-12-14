import type { StorePlanPaymentMethod } from "@prisma/client";

import { paymentMethodOrder } from "@/constants/payment-methods";
import { env } from "@/lib/env";

export type AvailablePaymentMethod = {
  method: StorePlanPaymentMethod;
  details: Array<{ label: string; value: string }>;
};

/** Only methods with real account details, so nobody sends money to a placeholder. */
export function getAvailablePaymentMethods(): AvailablePaymentMethod[] {
  return paymentMethodOrder.flatMap((method) => {
    const details = getDetails(method);

    return details ? [{ method, details }] : [];
  });
}

function getDetails(method: StorePlanPaymentMethod): AvailablePaymentMethod["details"] | null {
  const beneficiary = env.PAYMENT_BENEFICIARY_NAME;

  if (method === "BANK_OF_PALESTINE" && env.PAYMENT_BANK_ACCOUNT) {
    return [
      { label: "اسم المستفيد", value: beneficiary },
      { label: "رقم الحساب", value: env.PAYMENT_BANK_ACCOUNT },
      { label: "ملاحظة التحويل", value: "اكتب اسمك ورقم جوالك في وصف الحوالة" },
    ];
  }

  if (method === "PAYPAL" && env.PAYMENT_PAYPAL_EMAIL) {
    return [
      { label: "البريد", value: env.PAYMENT_PAYPAL_EMAIL },
      { label: "العملة", value: "شيكل أو ما يعادله" },
      { label: "الملاحظة", value: "اكتب اسم حسابك في أرزاق" },
    ];
  }

  if (method === "JAWAL_PAY" && env.PAYMENT_JAWAL_PAY_NUMBER) {
    return [
      { label: "اسم المحفظة", value: beneficiary },
      { label: "رقم المحفظة", value: env.PAYMENT_JAWAL_PAY_NUMBER },
      { label: "ملاحظة التحويل", value: "اكتب اسمك ورقم جوالك" },
    ];
  }

  return null;
}
