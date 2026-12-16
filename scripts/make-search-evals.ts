import { writeFileSync } from "node:fs";

import { z } from "zod";

import { requestCompletion } from "@/lib/ai/client";
import { buildMessages } from "@/lib/ai/messages";

import { demoServices } from "./demo/services";

/**
 * Writes evals/search.jsonl: 100 search phrases in Gaza dialect, each with the skill it asks for.
 * The phrases come from a model, not from whoever wrote the search vocabulary, so the test is not
 * shaped by the dictionary it tests. The model never sees the vocabulary.
 * Every 10 phrases, 3 go to "tune" (allowed for adjusting weights and words) and 7 to "test"
 * (only measured).
 *
 * The skills are those of the demo data (scripts/demo/services.ts).
 *
 *   node --env-file=.env --import tsx scripts/make-search-evals.ts
 */

const regionValues = ["NORTH_GAZA", "GAZA_CITY", "CENTRAL", "KHAN_YOUNIS", "RAFAH"] as const;
const styles = {
  problem:
    "Describe only the problem or the need, as people do. Do NOT use the name of the service or the job title.",
  place:
    "Name the service casually, as people say it, and add a town, camp or neighbourhood in the Gaza Strip.",
  urgent: "Say it is urgent, in dialect, and describe the need in your own words.",
  short: "Two or three words only, as typed quickly on a phone, possibly with a spelling mistake.",
} as const;
type Style = keyof typeof styles;
const rotation: Style[] = ["problem", "place", "problem", "urgent", "place", "short", "problem"];
// Groq's free plan allows 8,000 tokens a minute, so small batches with a pause between them.
const BATCH = 10;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const replySchema = z.object({
  queries: z.array(
    z.object({
      n: z.number().int(),
      text: z.string().min(2).max(160),
      region: z.enum(regionValues).nullable(),
    }),
  ),
});

const instructions = `You write test data for a services marketplace in the Gaza Strip.
For every numbered item in the data, write ONE search phrase that a resident of Gaza would type
to find someone offering the given skill. Write in Palestinian Arabic as spoken in Gaza, the way
people really type: informal, sometimes without hamza, sometimes with small spelling mistakes.
Follow the item's style. Vary the wording; never reuse a phrase.
If the phrase names a place, set "region" to where that place is:
NORTH_GAZA (Jabalia, Beit Lahia, Beit Hanoun), GAZA_CITY (Rimal, Shujaiya, Sheikh Radwan, Tal al-Hawa,
Shati camp), CENTRAL (Deir al-Balah, Nuseirat, Bureij, Maghazi, Zawaida), KHAN_YOUNIS (Bani Suheila,
Abasan, Khuza'a, Qarara, Mawasi), RAFAH (Tal al-Sultan, Shaboura). Otherwise set it to null.
Return one entry per item, with the item's number as "n".`;

function seededShuffle<T>(items: T[], seed: number): T[] {
  const result = [...items];
  let state = seed;

  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    const other = state % (index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }

  return result;
}

async function main() {
  const apiKey = process.env.GROQ_API_KEY;
  const skills = Object.keys(demoServices);

  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not set.");
  }

  // Every skill once, then a second phrase for as many as it takes to reach 100.
  const order = seededShuffle(skills, 2026);
  const specs = Array.from({ length: 100 }, (_, index) => ({
    n: index + 1,
    skill: order[index % order.length],
    style: rotation[index % rotation.length],
  }));
  const lines: string[] = [];

  for (let start = 0; start < specs.length; start += BATCH) {
    const batch = specs.slice(start, start + BATCH);
    const { data } = await requestCompletion({
      apiKey,
      model: process.env.AI_TEXT_MODEL ?? "openai/gpt-oss-120b",
      messages: buildMessages(
        instructions,
        batch.map((spec) => ({ n: spec.n, skill: spec.skill, style: styles[spec.style] })),
      ),
      schema: replySchema,
      schemaName: "search_phrases",
      timeoutMs: 120_000,
      maxOutputTokens: 3_500,
      temperature: 0.9,
    });

    for (const spec of batch) {
      const reply = data.queries.find((query) => query.n === spec.n);

      if (!reply) {
        throw new Error(`No phrase for item ${spec.n}`);
      }

      lines.push(
        JSON.stringify({
          id: spec.n,
          split: (spec.n - 1) % 10 < 3 ? "tune" : "test",
          query: reply.text.trim(),
          skill: spec.skill,
          region: reply.region,
          style: spec.style,
        }),
      );
    }

    console.log(`Items ${start + 1}–${start + batch.length} written.`);

    if (start + BATCH < specs.length) {
      await sleep(60_000);
    }
  }

  writeFileSync("evals/search.jsonl", `${lines.join("\n")}\n`, "utf8");
  console.log(`Saved ${lines.length} phrases to evals/search.jsonl`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
