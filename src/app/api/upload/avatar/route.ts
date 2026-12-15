import { createImageUploadHandler } from "@/lib/image-upload-handler";

export const POST = createImageUploadHandler({
  folder: "avatars",
  maxBytes: 450 * 1024,
  messages: {
    missing: "الصورة مطلوبة",
    tooLarge: "حجم الصورة بعد الضغط يجب ألا يتجاوز 450KB",
    failed: "تعذر رفع الصورة، حاول مرة أخرى",
  },
});
