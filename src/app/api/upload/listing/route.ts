import { createImageUploadHandler } from "@/lib/image-upload-handler";

export const POST = createImageUploadHandler({
  folder: "listings",
  maxBytes: 1024 * 1024,
  messages: {
    missing: "الصورة مطلوبة",
    tooLarge: "حجم الصورة بعد الضغط يجب ألا يتجاوز 1MB",
    failed: "تعذر رفع الصورة، حاول مرة أخرى",
  },
});
