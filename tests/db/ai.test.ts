import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { AiSettings } from "@/lib/ai/config";
import { generateStructured, type AiPrompt } from "@/lib/ai/generate";
import { PHONE_PLACEHOLDER } from "@/lib/ai/redact";
import { prisma } from "@/lib/prisma";
import { decideSuggestion, saveSuggestion } from "@/services/ai-suggestion.service";
import { createUser } from "./factories";

const prompt: AiPrompt<{ bio: string }> = {
  feature: "PROFILE_IMPROVER",
  version: "test-bio@1",
  instructions: "Rewrite the bio.",
  schema: z.object({ bio: z.string() }),
};

function settings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    apiKey: "test-key",
    model: "openai/gpt-oss-20b",
    fastModel: "openai/gpt-oss-20b",
    enabledFeatures: new Set(["PROFILE_IMPROVER"]),
    dailyRequestLimit: 1_000,
    userDailyLimit: 3,
    timeoutMs: 1_000,
    geminiApiKey: undefined,
    embeddingModel: "gemini-embedding-2",
    searchDailyLimit: 1_000,
    ...overrides,
  };
}

function replying(content: unknown) {
  return vi.fn(async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 200, completion_tokens: 40 },
    }),
  );
}

const sentBodies = (fetchImpl: ReturnType<typeof vi.fn>) =>
  fetchImpl.mock.calls.map(([, init]) => String((init as RequestInit).body));

describe("AI requests", () => {
  beforeEach(async () => {
    await prisma.aiSuggestion.deleteMany();
    await prisma.aiUsageLog.deleteMany();
  });

  it("never sends a phone number, removes one the model writes, and logs counts only", async () => {
    const user = await createUser();
    const fetchImpl = replying({ bio: "سباك بخبرة. اتصل على 0599123456" });

    const result = await generateStructured(
      prompt,
      { bio: "سباك شاطر رقمي 059-912-3456 أو ٠٥٦٧٧٧٨٨٩٩" },
      { userId: user.id, settings: settings(), fetchImpl },
    );

    const [body] = sentBodies(fetchImpl);
    expect(body).not.toMatch(/912|3456|٠٥٦|0567/);
    expect(result.sentInput).toEqual({
      bio: `سباك شاطر رقمي ${PHONE_PLACEHOLDER} أو ${PHONE_PLACEHOLDER}`,
    });
    expect(result.data.bio).toBe(`سباك بخبرة. اتصل على ${PHONE_PLACEHOLDER}`);

    const log = await prisma.aiUsageLog.findUniqueOrThrow({ where: { id: result.usageLogId } });
    expect(log).toMatchObject({
      userId: user.id,
      feature: "PROFILE_IMPROVER",
      promptVersion: "test-bio@1",
      status: "SUCCESS",
      inputTokens: 200,
      outputTokens: 40,
    });
  });

  it("does nothing when the feature is off or there is no key", async () => {
    const fetchImpl = replying({ bio: "x" });

    for (const off of [settings({ enabledFeatures: new Set() }), settings({ apiKey: undefined })]) {
      await expect(
        generateStructured(prompt, { bio: "x" }, { userId: null, settings: off, fetchImpl }),
      ).rejects.toMatchObject({ code: "disabled" });
    }

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await prisma.aiUsageLog.count()).toBe(0);
  });

  it("stops a user at the daily limit without calling the model", async () => {
    const user = await createUser();
    const other = await createUser();
    const fetchImpl = replying({ bio: "x" });
    const run = (userId: string) =>
      generateStructured(prompt, { bio: "x" }, { userId, settings: settings(), fetchImpl });

    await run(user.id);
    await run(user.id);
    await run(user.id);
    await expect(run(user.id)).rejects.toMatchObject({ code: "quota_exceeded" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    // Refused requests do not count, and other users have their own limit.
    await expect(run(user.id)).rejects.toMatchObject({ code: "quota_exceeded" });
    await expect(run(other.id)).resolves.toBeDefined();

    expect(
      await prisma.aiUsageLog.count({ where: { userId: user.id, status: "QUOTA_EXCEEDED" } }),
    ).toBe(2);
  });

  it("stops everyone at the site limit, even when requests arrive together", async () => {
    const users = await Promise.all([createUser(), createUser(), createUser(), createUser()]);
    const fetchImpl = replying({ bio: "x" });

    const results = await Promise.allSettled(
      users.map((user) =>
        generateStructured(
          prompt,
          { bio: "x" },
          {
            userId: user.id,
            settings: settings({ dailyRequestLimit: 2 }),
            fetchImpl,
          },
        ),
      ),
    );

    expect(results.filter((result) => result.status === "fulfilled").length).toBeLessThanOrEqual(2);
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("ignores usage older than 24 hours", async () => {
    const user = await createUser();
    await prisma.aiUsageLog.createMany({
      data: Array.from({ length: 3 }, () => ({
        userId: user.id,
        feature: "PROFILE_IMPROVER" as const,
        model: "m",
        promptVersion: "v",
        status: "SUCCESS" as const,
        createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      })),
    });

    await expect(
      generateStructured(
        prompt,
        { bio: "x" },
        {
          userId: user.id,
          settings: settings(),
          fetchImpl: replying({ bio: "x" }),
        },
      ),
    ).resolves.toBeDefined();
  });

  it("logs a failed reply with its reason", async () => {
    const user = await createUser();

    await expect(
      generateStructured(
        prompt,
        { bio: "x" },
        {
          userId: user.id,
          settings: settings(),
          fetchImpl: replying({ wrong: true }),
        },
      ),
    ).rejects.toMatchObject({ code: "bad_response" });

    const log = await prisma.aiUsageLog.findFirstOrThrow({ where: { userId: user.id } });
    expect(log).toMatchObject({ status: "FAILED", errorCode: "bad_response" });
    expect(log.latencyMs).not.toBeNull();
  });
});

describe("AI suggestions", () => {
  async function suggestion() {
    const user = await createUser();
    const result = await generateStructured(
      prompt,
      { bio: "قديم" },
      {
        userId: user.id,
        settings: settings(),
        fetchImpl: replying({ bio: "جديد" }),
      },
    );
    const { id } = await saveSuggestion(user.id, prompt, result);

    return { user, id };
  }

  it("stores the suggestion with what was sent and links it to the usage row", async () => {
    const { id } = await suggestion();
    const saved = await prisma.aiSuggestion.findUniqueOrThrow({ where: { id } });

    expect(saved).toMatchObject({
      status: "PENDING",
      input: { bio: "قديم" },
      output: { bio: "جديد" },
      promptVersion: "test-bio@1",
    });
    expect(saved.usageLogId).not.toBeNull();
  });

  it("only the owner decides, once", async () => {
    const { user, id } = await suggestion();
    const stranger = await createUser();

    expect(
      await decideSuggestion(
        { userId: stranger.id, suggestionId: id, feature: "PROFILE_IMPROVER" },
        { decision: "ACCEPTED" },
      ),
    ).toBeNull();
    expect(
      await decideSuggestion(
        { userId: user.id, suggestionId: id, feature: "PROFILE_IMPROVER" },
        { decision: "EDITED", finalOutput: { bio: "معدّل" } },
      ),
    ).toEqual({ finalOutput: { bio: "معدّل" } });
    expect(
      await decideSuggestion(
        { userId: user.id, suggestionId: id, feature: "PROFILE_IMPROVER" },
        { decision: "ACCEPTED" },
      ),
    ).toBeNull();

    const saved = await prisma.aiSuggestion.findUniqueOrThrow({ where: { id } });
    expect(saved.status).toBe("EDITED");
    expect(saved.decidedAt).not.toBeNull();
  });

  it("a rejection keeps nothing", async () => {
    const { user, id } = await suggestion();

    expect(
      await decideSuggestion(
        { userId: user.id, suggestionId: id, feature: "PROFILE_IMPROVER" },
        { decision: "REJECTED" },
      ),
    ).toEqual({
      finalOutput: null,
    });
    expect((await prisma.aiSuggestion.findUniqueOrThrow({ where: { id } })).finalOutput).toBeNull();
  });
});
