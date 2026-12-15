import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

import { R2_BUCKET, R2_PRIVATE_BUCKET, R2_PUBLIC_URL, r2Client } from "@/lib/r2";

export async function uploadToR2({
  key,
  body,
  contentType,
  isPrivate = false,
}: {
  key: string;
  body: Buffer;
  contentType: string;
  isPrivate?: boolean;
}): Promise<void> {
  await r2Client.send(
    new PutObjectCommand({
      Bucket: isPrivate ? R2_PRIVATE_BUCKET : R2_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: isPrivate ? "private, no-store" : "public, max-age=31536000, immutable",
    }),
  );
}

export async function deleteFromR2(key: string): Promise<void> {
  await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
}

/** Reads a private file. Files uploaded before the private bucket existed are in the main one. */
export async function readPrivateFile(key: string): Promise<Uint8Array | null> {
  for (const bucket of new Set([R2_PRIVATE_BUCKET, R2_BUCKET])) {
    try {
      const object = await r2Client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));

      return (await object.Body?.transformToByteArray()) ?? null;
    } catch (error) {
      if (!(error instanceof Error) || !["NoSuchKey", "NotFound"].includes(error.name)) {
        throw error;
      }
    }
  }

  return null;
}

export function getPublicUrl(key: string): string {
  return `${R2_PUBLIC_URL.replace(/\/+$/, "")}/${key}`;
}
