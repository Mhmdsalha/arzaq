import { createImageUploadHandler } from "@/lib/image-upload-handler";

export const POST = createImageUploadHandler({
  folder: "payment-proofs",
  maxBytes: 1024 * 1024,
  isPrivate: true,
  messages: {
    missing: "إشعار الدفع مطلوب",
    tooLarge: "حجم إشعار الدفع بعد الضغط يجب ألا يتجاوز 1MB",
    failed: "تعذر رفع إشعار الدفع، حاول مرة أخرى",
  },
});
