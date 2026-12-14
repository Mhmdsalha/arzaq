import { NextResponse, type NextRequest } from "next/server";

import { logAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { requireNotBanned } from "@/lib/authGuards";
import { validateCSRFToken } from "@/lib/csrf";
import { detectImageType, IMAGE_TYPES } from "@/lib/image-signature";
import type { UploadFolder } from "@/lib/r2Utils";
import { rateLimitHeaders, rateLimiters } from "@/lib/rateLimit";
import { getPublicUrl, uploadToR2 } from "@/lib/uploadImage";

// Room for the multipart envelope around the file itself.
const MULTIPART_OVERHEAD_BYTES = 16 * 1024;

type ImageUploadOptions = {
  folder: UploadFolder;
  maxBytes: number;
  /** Private files get no public URL. They are read through an authenticated route. */
  isPrivate?: boolean;
  messages: {
    missing: string;
    tooLarge: string;
    failed: string;
  };
};

export function createImageUploadHandler({
  folder,
  maxBytes,
  isPrivate = false,
  messages,
}: ImageUploadOptions) {
  return async function POST(req: NextRequest) {
    const session = await auth();

    if (!session?.user?.id) {
      return errorResponse("غير مصرح", 401);
    }

    const userId = session.user.id;

    if (!validateCSRFToken(req.headers.get("x-csrf-token") ?? "", userId)) {
      return errorResponse("طلب غير مصرح به", 403);
    }

    const limit = await rateLimiters.upload(userId);

    if (!limit.success) {
      return errorResponse("تم تجاوز حد الرفع، حاول لاحقاً", 429, rateLimitHeaders(limit));
    }

    try {
      await requireNotBanned();
    } catch {
      return errorResponse("تم تعليق حسابك", 403);
    }

    // Refuse an oversized body before reading it into memory.
    if (Number(req.headers.get("content-length") ?? 0) > maxBytes + MULTIPART_OVERHEAD_BYTES) {
      return errorResponse(messages.tooLarge, 413);
    }

    const formData = await req.formData().catch(() => null);
    const file = formData?.get("file");

    if (!(file instanceof File)) {
      return errorResponse(messages.missing, 400);
    }

    if (file.size > maxBytes) {
      return errorResponse(messages.tooLarge, 413);
    }

    const body = Buffer.from(await file.arrayBuffer());
    const contentType = detectImageType(body);

    if (!contentType) {
      return errorResponse("الملف ليس صورة صحيحة، يُسمح بـ JPG و PNG و WebP فقط", 400);
    }

    const key = `${folder}/${userId}/${Date.now()}-${crypto.randomUUID()}.${IMAGE_TYPES[contentType]}`;

    try {
      await uploadToR2({ key, body, contentType, isPrivate });
    } catch (error) {
      console.error(`Uploading to ${folder} failed`, error);

      return errorResponse(messages.failed, 500);
    }

    logAudit("UPLOAD_FILE", {
      userId,
      entityType: "R2Object",
      entityId: key,
      metadata: { folder, contentType, fileSize: file.size },
    });

    return NextResponse.json(isPrivate ? { key } : { key, publicUrl: getPublicUrl(key) });
  };
}

function errorResponse(error: string, status: number, headers?: HeadersInit) {
  return NextResponse.json({ error }, { status, headers });
}
