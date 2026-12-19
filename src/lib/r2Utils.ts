import { env } from "@/lib/env";

export type UploadFolder = "avatars" | "listings" | "payment-proofs" | "dispute-evidence";

const SAFE_FILE_NAME = /^[A-Za-z0-9-]+\.(?:jpe?g|png|webp)$/;

export function extractR2Key(url: string): string | null {
  if (!url) {
    return null;
  }

  try {
    const base = new URL(`${env.CLOUDFLARE_R2_PUBLIC_URL.replace(/\/+$/, "")}/`);
    const parsed = new URL(url);

    if (parsed.origin !== base.origin || !parsed.pathname.startsWith(base.pathname)) {
      return null;
    }

    return decodeURIComponent(parsed.pathname.slice(base.pathname.length)) || null;
  } catch {
    return null;
  }
}

/** True only for a file this user uploaded into this folder. */
export function isOwnKey(key: string, folder: UploadFolder, userId: string): boolean {
  const prefix = `${folder}/${userId}/`;

  return Boolean(userId) && key.startsWith(prefix) && SAFE_FILE_NAME.test(key.slice(prefix.length));
}

export function isOwnR2Url(url: string, folder: UploadFolder, userId: string): boolean {
  const key = extractR2Key(url);

  return key !== null && isOwnKey(key, folder, userId);
}
