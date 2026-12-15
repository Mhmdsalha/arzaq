import { headers } from "next/headers";

type HeaderReader = Pick<Headers, "get">;

/** The client address as reported by the hosting proxy, or "unknown" when it is missing. */
export function getRequestIp(headersList: HeaderReader): string {
  return (
    headersList.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headersList.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

export async function getClientIP(): Promise<string> {
  return getRequestIp(await headers());
}
