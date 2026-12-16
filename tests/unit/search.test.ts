import { describe, expect, it, vi } from "vitest";

import { AiError } from "@/lib/ai/client";
import { bytesToVector, dot, embedTexts, unitVector, vectorToBytes } from "@/lib/ai/embeddings";
import { normalizeArabic, searchTokens, stemArabic } from "@/lib/arabic";
import { parseQuery, skillsInText, wordMatches } from "@/services/search/query";
import {
  availableScore,
  fuse,
  keywordScore,
  rankProviders,
  type RankedFacts,
  ratingScore,
  regionScore,
} from "@/services/search/rank";

describe("Arabic normalisation", () => {
  it("treats the common spellings of one word as the same", () => {
    expect(normalizeArabic("مُدَرِّسَة")).toBe(normalizeArabic("مدرسه"));
    expect(normalizeArabic("أحمد إسلام آمال")).toBe("احمد اسلام امال");
    expect(normalizeArabic("مستشفى")).toBe("مستشفي");
    expect(normalizeArabic("سبـــاك")).toBe("سباك");
    expect(normalizeArabic("٠٥٩ ۱۲")).toBe("059 12");
    expect(normalizeArabic("كهرباء، مستعجل!")).toBe("كهرباء مستعجل");
  });

  it("drops one attached particle but keeps short words whole", () => {
    expect(stemArabic("بالسباكة")).toBe("سباكة");
    expect(stemArabic("والنجار")).toBe("نجار");
    expect(stemArabic("الضو")).toBe("الضو");
    expect(searchTokens("للتدريس في البيت")).toEqual(["تدريس", "في", "بيت"]);
    // A word that only starts with ب or ل keeps it; matching tries it with and without.
    expect(stemArabic("بلاط")).toBe("بلاط");
    expect(stemArabic("البلاط")).toBe("بلاط");
  });
});

describe("reading a search phrase", () => {
  it("finds the skill when the phrase only describes the problem", () => {
    expect(parseQuery("الحمام بيسرب مي").skills).toEqual(["سباكة"]);
    expect(parseQuery("القاطع بنزل كل شوي").skills).toEqual(["كهرباء"]);
    expect(parseQuery("بدي حدا يركبلي الواح عالسطح").skills).toEqual(["طاقة شمسية"]);
  });

  it("reads places down to camps and neighbourhoods", () => {
    expect(parseQuery("سباك في النصيرات").regions).toEqual(["CENTRAL"]);
    expect(parseQuery("كهربائي بني سهيلا").regions).toEqual(["KHAN_YOUNIS"]);
    // The longer name wins: «شمال غزة» is not Gaza City.
    expect(parseQuery("نجار بشمال غزة").regions).toEqual(["NORTH_GAZA"]);
    expect(parseQuery("مصمم اونلاين").online).toBe(true);
  });

  it("does not take ordinary words for places", () => {
    expect(parseQuery("تبليط الدرج").regions).toEqual([]);
  });

  it("notices urgency and keeps leftover words", () => {
    const parsed = parseQuery("بدي سباك ضروري للمطبخ");

    expect(parsed.urgent).toBe(true);
    expect(parsed.skills).toEqual(["سباكة"]);
    expect(parsed.terms).toEqual(["مطبخ"]);
  });

  it("matches short word endings only", () => {
    expect(wordMatches("سباكين", "سباك")).toBe(true);
    expect(wordMatches("سباكه", "سباك")).toBe(true);
    expect(wordMatches("سب", "سباك")).toBe(false);
    expect(wordMatches("مي", "ميكانيك")).toBe(false);
    expect(wordMatches("بخانيونس", "خانيونس")).toBe(true);
    expect(wordMatches("بلاط", "بلاط")).toBe(true);
  });

  it("reads a provider's title for skills they did not pick", () => {
    expect(skillsInText("سباك وفني صيانة مواسير")).toEqual(["سباكة"]);
  });
});

function provider(overrides: Partial<RankedFacts> = {}): RankedFacts {
  return {
    id: "p",
    region: "GAZA_CITY",
    serviceAreas: [],
    workMode: "FIELD",
    isAvailable: true,
    hours: null,
    rating: 0,
    reviews: 0,
    skills: new Set(),
    words: new Set(),
    ...overrides,
  };
}

describe("ranking", () => {
  const now = new Date("2026-12-16T09:00:00Z"); // 11:00 on a Wednesday in Gaza

  it("scores a matching skill above words alone", () => {
    const query = parseQuery("سباك مطبخ");
    const plumber = provider({ skills: new Set(["سباكة"]) });
    const wordsOnly = provider({ words: new Set(["مطبخ"]) });

    expect(keywordScore(query, plumber)).toBeGreaterThan(keywordScore(query, wordsOnly));
    expect(keywordScore(query, provider())).toBe(0);
  });

  it("gives first place in both lists a relevance of 1", () => {
    const fused = fuse(
      new Map([
        ["a", 1],
        ["b", 0.5],
        ["c", 0],
      ]),
      new Map([
        ["a", 0.8],
        ["b", 0.7],
      ]),
    );

    expect(fused.get("a")).toBeCloseTo(1);
    expect(fused.get("b")).toBeLessThan(1);
    expect(fused.has("c")).toBe(false);
  });

  it("does not let one five-star review beat forty at 4.8", () => {
    expect(ratingScore(5, 1, 4)).toBeLessThan(ratingScore(4.8, 40, 4));
    expect(ratingScore(0, 0, 4)).toBeCloseTo(0.75);
  });

  it("prefers the home region, then a service area, and is neutral without a place", () => {
    const place = { regions: ["KHAN_YOUNIS" as const], online: false };

    expect(regionScore(place, provider({ region: "KHAN_YOUNIS" }))).toBe(1);
    expect(regionScore(place, provider({ serviceAreas: ["KHAN_YOUNIS"] }))).toBe(0.8);
    expect(regionScore(place, provider())).toBe(0);
    expect(regionScore({ regions: [], online: false }, provider())).toBe(0.5);
    expect(regionScore({ regions: [], online: true }, provider({ workMode: "FIELD" }))).toBe(0);
  });

  it("is available now only inside working hours", () => {
    const hours = { days: [0, 1, 2, 3, 4], from: "08:00", to: "16:00" };

    expect(availableScore(provider({ hours }), now)).toBe(1);
    expect(availableScore(provider({ hours: { ...hours, from: "13:00" } }), now)).toBe(0.2);
    expect(availableScore(provider(), now)).toBe(0.5);
    expect(availableScore(provider({ isAvailable: false, hours }), now)).toBe(0);
  });

  it("explains each result with the facts that were used", () => {
    const [first] = rankProviders({
      query: parseQuery("سباك في خانيونس"),
      place: { regions: ["KHAN_YOUNIS"], online: false },
      providers: [
        provider({
          id: "a",
          region: "KHAN_YOUNIS",
          skills: new Set(["سباكة"]),
          rating: 4.8,
          reviews: 23,
          hours: { days: [3], from: "08:00", to: "16:00" },
        }),
      ],
      similarity: null,
      siteAverage: 4,
      now,
    });

    expect(first.reasons).toEqual([
      "يطابق: سباكة",
      "في خانيونس",
      "تقييم 4.8 من 23 مراجعة",
      "متاح الآن",
    ]);
  });

  it("uses meaning to find a provider the words miss, and leaves out weak matches", () => {
    const providers = [
      provider({ id: "match", skills: new Set(["سباكة"]) }),
      provider({ id: "meaning" }),
      provider({ id: "unrelated" }),
    ];
    const ranked = rankProviders({
      query: parseQuery("مواسير"),
      place: { regions: [], online: false },
      providers,
      similarity: new Map([
        ["match", 0.8],
        ["meaning", 0.75],
        ["unrelated", 0.3],
      ]),
      siteAverage: 4,
      now,
    });

    expect(ranked.map((result) => result.id)).toEqual(["match", "meaning"]);
    expect(ranked[1].reasons).toEqual(["قريب من طلبك"]);
  });

  it("ranks by urgency weights when the phrase is urgent", () => {
    // Well rated, but gave no working hours.
    const rated = provider({ id: "rated", skills: new Set(["سباكة"]), rating: 5, reviews: 60 });
    const availableNow = provider({
      id: "now",
      skills: new Set(["سباكة"]),
      hours: { days: [3], from: "08:00", to: "16:00" },
    });
    const rank = (text: string) =>
      rankProviders({
        query: parseQuery(text),
        place: { regions: [], online: false },
        providers: [rated, availableNow],
        similarity: null,
        siteAverage: 4,
        now,
      }).map((result) => result.id);

    expect(rank("سباك")[0]).toBe("rated");
    expect(rank("سباك ضروري")[0]).toBe("now");
  });
});

describe("Gemini embeddings", () => {
  const request = (fetchImpl: typeof fetch) =>
    embedTexts({
      apiKey: "k",
      model: "gemini-embedding-2",
      texts: ["سباك", "مدرس"],
      kind: "query",
      timeoutMs: 1_000,
      fetchImpl,
      sleep: async () => {},
    });

  it("returns unit-length vectors in order", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));

      expect(body.requests[0].taskType).toBe("RETRIEVAL_QUERY");
      expect(body.requests[0].outputDimensionality).toBe(768);

      return Response.json({ embeddings: [{ values: [3, 4] }, { values: [0, 2] }] });
    });
    const [first, second] = await request(fetchImpl as unknown as typeof fetch);

    expect([...first]).toEqual([expect.closeTo(0.6), expect.closeTo(0.8)]);
    expect(dot(second, second)).toBeCloseTo(1);
  });

  it("fails fast on the rate limit and retries a server error once", async () => {
    await expect(
      request((async () => new Response("{}", { status: 429 })) as unknown as typeof fetch),
    ).rejects.toMatchObject({ code: "rate_limited" });

    const flaky = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(Response.json({ embeddings: [{ values: [1] }, { values: [1] }] }));
    await expect(request(flaky as unknown as typeof fetch)).resolves.toHaveLength(2);
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it("rejects a reply with the wrong number of vectors", async () => {
    const error = await request((async () =>
      Response.json({ embeddings: [{ values: [1] }] })) as unknown as typeof fetch).catch(
      (caught) => caught,
    );

    expect(error).toBeInstanceOf(AiError);
    expect(error.code).toBe("bad_response");
  });

  it("stores vectors as bytes without changing them", () => {
    const vector = unitVector([0.1, -0.2, 0.3]);

    expect([...bytesToVector(vectorToBytes(vector))]).toEqual([...vector]);
  });
});
