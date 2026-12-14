import { S3Client } from "@aws-sdk/client-s3";

import { env } from "@/lib/env";

export const r2Client = new S3Client({
  region: "auto",
  endpoint: `https://${env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: env.CLOUDFLARE_R2_ACCESS_KEY_ID,
    secretAccessKey: env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
  },
});

export const R2_BUCKET = env.CLOUDFLARE_R2_BUCKET_NAME;
/** Optional bucket without a public URL. Payment proofs go there when it is configured. */
export const R2_PRIVATE_BUCKET = env.CLOUDFLARE_R2_PRIVATE_BUCKET_NAME ?? R2_BUCKET;
export const R2_PUBLIC_URL = env.CLOUDFLARE_R2_PUBLIC_URL;
