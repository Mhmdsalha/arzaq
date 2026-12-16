import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AiSettings } from "@/lib/ai/config";
import { generateStructured } from "@/lib/ai/generate";
import { prisma } from "@/lib/prisma";
import { saveSuggestion } from "@/services/ai-suggestion.service";
import {
  decideProfileText,
  profileTextPrompt,
  type ProfileFacts,
} from "@/services/ai/profile-improver";
import { createUser } from "./factories";

const settings: AiSettings = {
  apiKey: "test-key",
  model: "openai/gpt-oss-20b",
  fastModel: "openai/gpt-oss-20b",
  enabledFeatures: new Set(["PROFILE_IMPROVER"]),
  dailyRequestLimit: 1_000,
  userDailyLimit: 50,
  timeoutMs: 1_000,
  geminiApiKey: undefined,
  embeddingModel: "gemini-embedding-2",
  searchDailyLimit: 1_000,
};

const facts: ProfileFacts = {
  currentTitle: "كهربائي",
  currentBio: "",
  skills: ["تمديدات كهرباء"],
  homeRegion: "مدينة غزة",
  otherAreas: [],
  workMode: "ميداني",
  yearsExperience: 6,
  startingPrice: "50 ₪ للزيارة",
  workingHours: null,
  extraNotes: "",
};

const goodText = {
  title: "فني كهرباء منازل",
  bio: "أعمل في تمديدات الكهرباء المنزلية في مدينة غزة منذ 6 سنوات، ويبدأ سعري من 50 شيكل للزيارة.",
  bioEn:
    "I install home electrical wiring in Gaza City, with 6 years of experience. From 50 ILS a visit.",
};

function replying(content: unknown) {
  return vi.fn(async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 300, completion_tokens: 120 },
    }),
  );
}

async function providerWithSuggestion(text = goodText) {
  const user = await createUser({
    accountType: "PROVIDER",
    profile: { create: { region: "GAZA_CITY", title: "كهربائي", bio: "قديم" } },
  });
  const result = await generateStructured(profileTextPrompt, facts, {
    userId: user.id,
    settings,
    fetchImpl: replying(text),
  });
  const { id } = await saveSuggestion(user.id, profileTextPrompt, result);

  return { user, id };
}

const profileOf = (userId: string) =>
  prisma.profile.findUniqueOrThrow({
    where: { userId },
    select: { title: true, bio: true, bioEn: true },
  });

describe("profile improver", () => {
  beforeEach(async () => {
    await prisma.aiSuggestion.deleteMany();
    await prisma.aiUsageLog.deleteMany();
  });

  it("refuses a text with a number the provider never gave, and saves nothing", async () => {
    const user = await createUser({ accountType: "PROVIDER" });

    await expect(
      generateStructured(profileTextPrompt, facts, {
        userId: user.id,
        settings,
        fetchImpl: replying({ ...goodText, bio: `${goodText.bio} أنجزت أكثر من 200 مشروع.` }),
      }),
    ).rejects.toMatchObject({ code: "failed_check" });

    const log = await prisma.aiUsageLog.findFirstOrThrow({ where: { userId: user.id } });
    expect(log).toMatchObject({ status: "FAILED", errorCode: "failed_check" });
    expect(await prisma.aiSuggestion.count({ where: { userId: user.id } })).toBe(0);
  });

  it("changes nothing until the provider decides", async () => {
    const { user } = await providerWithSuggestion();

    expect(await profileOf(user.id)).toEqual({ title: "كهربائي", bio: "قديم", bioEn: null });
  });

  it("writes the accepted text to the profile", async () => {
    const { user, id } = await providerWithSuggestion();

    expect(await decideProfileText(user.id, id, { decision: "ACCEPTED" })).toEqual({
      applied: true,
    });
    expect(await profileOf(user.id)).toEqual(goodText);
  });

  it("writes the provider's edited version, and keeps both on record", async () => {
    const { user, id } = await providerWithSuggestion();
    const edited = { ...goodText, title: "كهربائي منازل وطاقة شمسية", bioEn: "" };

    await decideProfileText(user.id, id, { decision: "EDITED", text: edited });

    expect(await profileOf(user.id)).toEqual({ ...edited, bioEn: null });
    const saved = await prisma.aiSuggestion.findUniqueOrThrow({ where: { id } });
    expect(saved).toMatchObject({ status: "EDITED", output: goodText, finalOutput: edited });
  });

  it("a rejection leaves the profile as it was", async () => {
    const { user, id } = await providerWithSuggestion();

    expect(await decideProfileText(user.id, id, { decision: "REJECTED" })).toEqual({
      applied: false,
    });
    expect(await profileOf(user.id)).toEqual({ title: "كهربائي", bio: "قديم", bioEn: null });
  });

  it("nobody else can apply it, and it applies once", async () => {
    const { user, id } = await providerWithSuggestion();
    const stranger = await createUser({
      accountType: "PROVIDER",
      profile: { create: { region: "RAFAH" } },
    });

    expect(await decideProfileText(stranger.id, id, { decision: "ACCEPTED" })).toBeNull();
    expect((await profileOf(stranger.id)).bio).toBeNull();

    await decideProfileText(user.id, id, { decision: "REJECTED" });
    expect(await decideProfileText(user.id, id, { decision: "ACCEPTED" })).toBeNull();
    expect((await profileOf(user.id)).bio).toBe("قديم");
  });
});
