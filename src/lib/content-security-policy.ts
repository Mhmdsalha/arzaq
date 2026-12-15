type PolicyOptions = {
  nonce: string;
  /** Public address of the image storage. */
  imageOrigin: string;
  isDevelopment: boolean;
};

/**
 * Scripts run only with the nonce of the current response, so injected markup cannot execute.
 * Inline styles stay allowed: framer-motion and next/image write style attributes.
 */
export function buildContentSecurityPolicy({ nonce, imageOrigin, isDevelopment }: PolicyOptions) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    `img-src 'self' data: blob: ${imageOrigin} https://images.unsplash.com`,
    "worker-src 'self' blob:",
    `connect-src 'self'${isDevelopment ? " ws: http://localhost:* http://127.0.0.1:*" : ""}`,
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}
