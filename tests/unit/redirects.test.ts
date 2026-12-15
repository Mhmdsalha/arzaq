import { describe, expect, it } from "vitest";

import { getPostLoginRedirect } from "@/lib/redirects";

describe("getPostLoginRedirect", () => {
  it("keeps paths on this site", () => {
    expect(getPostLoginRedirect("/jobs/1?tab=offers#top")).toBe("/jobs/1?tab=offers#top");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
    "",
    undefined,
  ])("sends %j to the dashboard", (callbackUrl) => {
    expect(getPostLoginRedirect(callbackUrl)).toBe("/dashboard");
  });
});
