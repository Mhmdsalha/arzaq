import { describe, expect, it } from "vitest";

import { detectImageType } from "@/lib/image-signature";
import { extractR2Key, isOwnKey, isOwnR2Url } from "@/lib/r2Utils";

const bytes = (...parts: Array<number | string>) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...part].map((char) => char.charCodeAt(0)) : [part],
    ),
  );

describe("detectImageType", () => {
  it("recognises the supported images", () => {
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(detectImageType(bytes(0x89, "PNG\r\n", 0x1a, "\n"))).toBe("image/png");
    expect(detectImageType(bytes("RIFF", 0, 0, 0, 0, "WEBP"))).toBe("image/webp");
  });

  it.each(["<svg onload=alert(1)>", "<!doctype html>", "GIF89a", "RIFF0000WAVE", ""])(
    "refuses %j",
    (content) => {
      expect(detectImageType(bytes(content))).toBeNull();
    },
  );
});

describe("file ownership", () => {
  const own = "listings/user-1/1700000000000-abc.png";

  it("accepts a file the user uploaded into this folder", () => {
    expect(isOwnKey(own, "listings", "user-1")).toBe(true);
    expect(isOwnR2Url(`https://images.example.com/${own}`, "listings", "user-1")).toBe(true);
  });

  it("refuses other users, other folders and path tricks", () => {
    expect(isOwnKey(own, "listings", "user-2")).toBe(false);
    expect(isOwnKey(own, "avatars", "user-1")).toBe(false);
    expect(isOwnKey("listings/user-1/../user-2/a.png", "listings", "user-1")).toBe(false);
    expect(isOwnKey("listings//a.png", "listings", "")).toBe(false);
    expect(
      isOwnR2Url(
        "https://images.example.com/listings/user-1/%2e%2e%2fuser-2%2fa.png",
        "listings",
        "user-1",
      ),
    ).toBe(false);
  });

  it("refuses files on other hosts", () => {
    expect(extractR2Key(`https://evil.example/${own}`)).toBeNull();
    expect(extractR2Key(`https://images.example.com.evil.example/${own}`)).toBeNull();
    expect(extractR2Key("not a url")).toBeNull();
  });
});
