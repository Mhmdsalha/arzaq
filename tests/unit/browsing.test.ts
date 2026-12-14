import { describe, expect, it } from "vitest";

import { isJobExpired } from "@/services/job-expiry";
import { providerFiltersSchema } from "@/schemas/provider.schema";
import { skillsByCategory } from "@/constants/skill-categories";
import { skills } from "../../prisma/reference-data";

describe("job expiry", () => {
  const now = new Date("2026-06-15T18:00:00Z");

  it("keeps a job open until the end of its last day", () => {
    expect(isJobExpired(new Date("2026-06-15T00:00:00Z"), now)).toBe(false);
    expect(isJobExpired(new Date("2026-06-14T00:00:00Z"), now)).toBe(true);
    expect(isJobExpired(null, now)).toBe(false);
  });
});

describe("provider filters", () => {
  it("ignores a wrong value without dropping the others", () => {
    expect(
      providerFiltersSchema.parse({ region: "MARS", category: "field", page: "-4", q: ["a", "b"] }),
    ).toMatchObject({
      region: undefined,
      category: "field",
      page: 1,
      q: undefined,
      trustedOnly: false,
    });
  });

  it("puts every skill in exactly one category", () => {
    const mapped = Object.values(skillsByCategory).flat();

    expect([...mapped].sort()).toEqual([...skills].sort());
  });
});
