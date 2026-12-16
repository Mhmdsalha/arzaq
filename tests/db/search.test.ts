import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import type { AiSettings } from "@/lib/ai/config";
import { reserveAiRequest } from "@/lib/ai/quota";
import { prisma } from "@/lib/prisma";
import { resetProviderIndex } from "@/services/search/provider-index";
import { searchProviders } from "@/services/search/provider-search";
import { createUser } from "./factories";

const settings: AiSettings = {
  apiKey: undefined,
  model: "openai/gpt-oss-20b",
  fastModel: "openai/gpt-oss-20b",
  enabledFeatures: new Set(["SEARCH"]),
  dailyRequestLimit: 1_000,
  userDailyLimit: 1_000,
  timeoutMs: 1_000,
  geminiApiKey: "test-key",
  embeddingModel: "test-embedding",
  searchDailyLimit: 1_000,
};

/** A fake Gemini: water problems point one way, maths the other, anything else a third. */
function fakeGemini() {
  const texts: string[] = [];
  const vectorFor = (text: string) => {
    if (/تسريب|تنقط/.test(text)) return [1, 0.1, 0];
    if (/رياضيات/.test(text)) return [0, 1, 0];
    return [0, 0, 1];
  };
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as {
      requests: Array<{ content: { parts: Array<{ text: string }> } }>;
    };
    const batch = body.requests.map((request) => request.content.parts[0].text);
    texts.push(...batch);

    return Response.json({ embeddings: batch.map((text) => ({ values: vectorFor(text) })) });
  }) as typeof fetch;

  return { fetchImpl, texts };
}

async function createProviders() {
  const plumbing = await prisma.skill.upsert({
    where: { slug: "سباكة" },
    update: {},
    create: { name: "سباكة", slug: "سباكة" },
  });
  // Trusted, so the tests can filter out providers made by other test files.
  const plumber = await createUser({
    name: "مقدم سباكة",
    accountType: "PROVIDER",
    profile: {
      create: {
        region: "KHAN_YOUNIS",
        isTrusted: true,
        title: "فني صيانة منزلية",
        bio: "أصلح تسريب المياه في البيوت. للتواصل 0599123456",
        skills: { create: { skillId: plumbing.id } },
      },
    },
  });
  const tutor = await createUser({
    name: "مقدم تدريس",
    accountType: "PROVIDER",
    profile: {
      create: { region: "RAFAH", isTrusted: true, title: "مدرس", bio: "دروس رياضيات للتوجيهي" },
    },
  });

  return { plumber, tutor };
}

const search = (q: string, fetchImpl: typeof fetch, overrides: Partial<AiSettings> = {}) =>
  searchProviders(
    { q, trustedOnly: true },
    { clientKey: randomUUID(), settings: { ...settings, ...overrides }, fetchImpl },
  );

beforeEach(async () => {
  resetProviderIndex();
  await prisma.profile.updateMany({ data: { isTrusted: false } });
  await prisma.searchQueryEmbedding.deleteMany();
});

describe("smart search", () => {
  it("finds a provider by meaning when no word matches, and sends no phone number", async () => {
    const { plumber } = await createProviders();
    const gemini = fakeGemini();

    const result = await search("المية بتنقط من السقف", gemini.fetchImpl);

    expect(result.usedAi).toBe(true);
    expect(result.items.map((item) => item.id)).toEqual([plumber.id]);
    expect(gemini.texts.some((text) => text.includes("تسريب"))).toBe(true);
    expect(gemini.texts.join("\n")).not.toContain("0599123456");

    const stored = await prisma.profileEmbedding.findUnique({
      where: { profileId: plumber.profile!.id },
    });
    expect(stored?.model).toBe("test-embedding");
  });

  it("asks the AI once per phrase and once per profile text", async () => {
    const { plumber } = await createProviders();
    const gemini = fakeGemini();

    await search("المية بتنقط من السقف", gemini.fetchImpl);
    const callsAfterFirst = gemini.texts.length;
    await search("المية بتنقط من السقف", gemini.fetchImpl);
    expect(gemini.texts.length).toBe(callsAfterFirst);

    // A changed bio is embedded again; the unchanged tutor is not. Providers made by other test
    // files may be embedded too, so only these two are checked.
    await prisma.profile.update({
      where: { userId: plumber.id },
      data: { bio: "أصلح تسريب المياه والمجاري" },
    });
    resetProviderIndex();
    await search("المية بتنقط من السقف", gemini.fetchImpl);
    const later = gemini.texts.slice(callsAfterFirst);

    expect(later.filter((text) => text.includes("أصلح تسريب المياه والمجاري"))).toHaveLength(1);
    expect(later.some((text) => text.includes("دروس رياضيات للتوجيهي"))).toBe(false);
  });

  it("keeps working with keywords when the AI fails, and explains the result", async () => {
    const { plumber } = await createProviders();
    const failing = (async () => new Response("{}", { status: 429 })) as unknown as typeof fetch;

    const result = await search("بدي سباك بخانيونس", failing);

    expect(result.usedAi).toBe(false);
    expect(result.understood).toMatchObject({ skills: ["سباكة"], regions: ["KHAN_YOUNIS"] });
    expect(result.items[0]?.id).toBe(plumber.id);
    expect(result.items[0]?.matchReasons).toEqual(["يطابق: سباكة", "في خانيونس"]);
  });

  it("does not call the AI when search by meaning is off", async () => {
    await createProviders();
    const gemini = fakeGemini();

    const result = await search("المية بتنقط من السقف", gemini.fetchImpl, {
      enabledFeatures: new Set(),
    });

    expect(gemini.texts).toEqual([]);
    expect(result.usedAi).toBe(false);
  });
});

describe("AI quota per model", () => {
  it("counts each model on its own", async () => {
    const reserve = (model: string) =>
      reserveAiRequest({
        userId: null,
        feature: "SEARCH",
        model,
        promptVersion: "test@1",
        dailyRequestLimit: 1,
        userDailyLimit: 10,
      });
    const full = `full-${randomUUID()}`;

    await reserve(full);
    await expect(reserve(full)).rejects.toMatchObject({ code: "quota_exceeded" });
    await expect(reserve(`other-${randomUUID()}`)).resolves.toEqual(expect.any(String));
  });
});
