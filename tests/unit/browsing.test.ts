import { describe, expect, it } from "vitest";

import { isJobExpired } from "@/services/job-expiry";
import { providerFiltersSchema } from "@/schemas/provider.schema";
import {
  categories,
  skillCategorySlug,
  skills,
  skillsByCategory,
} from "../../prisma/reference-data";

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

  it("puts every skill in exactly one existing category", () => {
    const slugs = categories.map((category) => category.slug);

    expect(new Set(skills).size).toBe(skills.length);
    expect(Object.keys(skillsByCategory).every((slug) => slugs.includes(slug))).toBe(true);
    expect(skillCategorySlug("سباكة")).toBe("field");
    expect(skillCategorySlug("غير موجودة")).toBeUndefined();
  });
});
