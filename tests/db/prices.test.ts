import { beforeEach, describe, expect, it } from "vitest";

import type { AiSettings } from "@/lib/ai/config";
import { prisma } from "@/lib/prisma";
import { answerPriceQuestion } from "@/services/prices/price-estimator";
import { resetPriceSamples } from "@/services/prices/samples";
import { createJobPost, createUser } from "./factories";

const settings: AiSettings = {
  apiKey: "test-key",
  model: "openai/gpt-oss-120b",
  fastModel: "openai/gpt-oss-20b",
  enabledFeatures: new Set(["PRICE_ESTIMATOR"]),
  dailyRequestLimit: 1_000,
  userDailyLimit: 1_000,
  timeoutMs: 1_000,
  geminiApiKey: undefined,
  embeddingModel: "test-embedding",
  searchDailyLimit: 1_000,
};

/** A fake Groq that replies with `reply` as the model's JSON. */
function groqReplying(reply: unknown) {
  return (async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    })) as unknown as typeof fetch;
}

// Eight agreed prices per metre from five tilers in Khan Younis.
const PRICES = [20, 22, 24, 26, 28, 30, 32, 34];

async function createTilingPrices() {
  const tiling = await prisma.skill.upsert({
    where: { slug: "تبليط" },
    update: {},
    create: { name: "تبليط", slug: "تبليط" },
  });
  const client = await createUser();
  const tilers = await Promise.all(
    Array.from({ length: 5 }, () =>
      createUser({
        accountType: "PROVIDER",
        profile: { create: { region: "KHAN_YOUNIS", skills: { create: { skillId: tiling.id } } } },
      }),
    ),
  );

  for (const [index, price] of PRICES.entries()) {
    await createJobPost(client.id, {
      title: "تبليط أرضية صالة",
      description: "مطلوب بليط لتبليط الأرضية",
      region: "KHAN_YOUNIS",
      workMode: "FIELD",
      status: "COMPLETED",
      offers: {
        create: {
          message: "جاهز",
          priceMin: price,
          priceMax: price,
          priceUnit: "METER",
          status: "ACCEPTED",
          providerId: tilers[index % tilers.length].id,
        },
      },
    } as never);
  }
}

beforeEach(async () => {
  resetPriceSamples();
  await prisma.aiAnswerCache.deleteMany();
  // Prices left by earlier runs of this file would change the percentiles.
  await prisma.offer.deleteMany({ where: { jobPost: { title: "تبليط أرضية صالة" } } });
});

describe("price estimates", () => {
  it("shows only numbers computed from stored prices, never one from the AI", async () => {
    await createTilingPrices();
    // The model slips a price in; the schema has no place for it.
    const fetchImpl = groqReplying({ skill: "تبليط", unit: "METER", quantity: 16, price: 999 });

    const answer = await answerPriceQuestion("قديش تبليط غرفة 4×4 في خانيونس", {
      clientKey: "test",
      settings,
      fetchImpl,
    });

    expect(answer.usedAi).toBe(true);
    expect(answer.understood).toEqual({
      skill: "تبليط",
      unit: "METER",
      region: "KHAN_YOUNIS",
      quantity: 16,
    });
    // Median of the eight prices is 27; the 25th and 75th percentiles are 23.5 and 30.5.
    expect(answer.estimate).toEqual({
      status: "ok",
      skill: "تبليط",
      unit: "METER",
      region: "KHAN_YOUNIS",
      widened: false,
      median: 27,
      low: 24,
      high: 31,
      prices: 8,
      providers: 5,
      total: { quantity: 16, median: 27 * 16, low: 24 * 16, high: 31 * 16 },
    });
    expect(JSON.stringify(answer)).not.toContain("999");
  });

  it("refuses a quantity the person never wrote", async () => {
    await createTilingPrices();

    const answer = await answerPriceQuestion("تبليط غرفة 4×4 في خانيونس", {
      clientKey: "test",
      settings,
      fetchImpl: groqReplying({ skill: "تبليط", unit: "METER", quantity: 20 }),
    });

    expect(answer.usedAi).toBe(false);
    expect(answer.estimate).toMatchObject({ status: "ok", median: 27, total: null });
  });

  it("works from the vocabulary alone when the AI is off", async () => {
    await createTilingPrices();

    const answer = await answerPriceQuestion("كم سعر متر البلاط بخانيونس", {
      clientKey: "test",
      settings: { ...settings, enabledFeatures: new Set() },
    });

    expect(answer.usedAi).toBe(false);
    expect(answer.estimate).toMatchObject({ status: "ok", unit: "METER", median: 27 });
  });

  it("says there is not enough data below 8 prices from 5 providers", async () => {
    await createTilingPrices();
    await prisma.offer.deleteMany({
      where: { jobPost: { title: "تبليط أرضية صالة" }, priceMin: { gte: 30 } },
    });

    const answer = await answerPriceQuestion("تبليط", {
      clientKey: "test",
      settings: { ...settings, enabledFeatures: new Set() },
    });

    expect(answer.estimate).toMatchObject({ status: "not_enough", prices: 5 });
  });
});
