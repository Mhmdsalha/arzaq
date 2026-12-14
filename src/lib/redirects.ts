const FALLBACK_PATH = "/dashboard";

/** Accepts paths on this site only. Anything a browser could read as another host is refused. */
export function getSafeCallbackPath(callbackUrl?: string): string | null {
  if (!callbackUrl?.startsWith("/")) {
    return null;
  }

  try {
    const base = "https://arzaq.invalid";
    const parsed = new URL(callbackUrl, base);

    return parsed.origin === base ? `${parsed.pathname}${parsed.search}${parsed.hash}` : null;
  } catch {
    return null;
  }
}

export function getPostLoginRedirect(callbackUrl?: string, defaultPath = FALLBACK_PATH): string {
  return getSafeCallbackPath(callbackUrl) ?? defaultPath;
}

export function getAuthRedirect(currentPath: string): string {
  return `/auth/login?callbackUrl=${encodeURIComponent(currentPath)}`;
}
