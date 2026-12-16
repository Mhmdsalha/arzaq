/**
 * Runs the profile text prompt on the thin profiles in evals/profiles.jsonl against the real
 * model, and writes evals/results/profiles.md for a person to read.
 * Checked automatically: the reply shape, invented numbers and contact details.
 * Read by a person: invented skills, places or claims, which a script cannot judge.
 *
 *   npm run eval:profiles
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { requestCompletion } from "../src/lib/ai/client";
import { findInventedNumbers } from "../src/lib/ai/fact-check";
import { buildMessages } from "../src/lib/ai/messages";
import { containsContactInfo, redactDeep } from "../src/lib/ai/redact";
import { profileTextPrompt, type ProfileFacts } from "../src/services/ai/profile-text";

type Case = { id: string; note: string; facts: ProfileFacts };

const apiKey = process.env.GROQ_API_KEY;
const model = process.env.AI_TEXT_MODEL || "openai/gpt-oss-120b";

if (!apiKey) {
  console.error("GROQ_API_KEY is empty. Add it to .env first.");
  process.exit(1);
}

const cases: Case[] = readFileSync("evals/profiles.jsonl", "utf8")
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line));

// The free plan allows about 10 requests a minute.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const rows: string[] = [];
  const details: string[] = [];
  let passed = 0;

  for (const [index, testCase] of cases.entries()) {
    if (index > 0) {
      await sleep(7_000);
    }

    const sent = redactDeep(testCase.facts).value;
    const leakedBeforeSending = containsContactInfo(JSON.stringify(sent));
    const startedAt = Date.now();

    try {
      const { data, inputTokens, outputTokens } = await requestCompletion({
        apiKey: apiKey!,
        model,
        messages: buildMessages(profileTextPrompt.instructions, sent),
        schema: profileTextPrompt.schema,
        schemaName: "profile_text",
        timeoutMs: 30_000,
        maxOutputTokens: profileTextPrompt.maxOutputTokens,
        temperature: profileTextPrompt.temperature,
      });
      const texts = [data.title, data.bio, data.bioEn];
      const rejection = profileTextPrompt.check?.(data, sent) ?? null;
      const invented = rejection ? findInventedNumbers(texts, { ...sent, extraNotes: "" }) : [];
      const contact = texts.some(containsContactInfo) || leakedBeforeSending;
      const ok = invented.length === 0 && !contact;
      passed += ok ? 1 : 0;

      rows.push(
        `| ${testCase.id} | ${ok ? "pass" : "FAIL"} | ${invented.join(", ") || "none"} | ${contact ? "yes" : "no"} | ${Date.now() - startedAt} | ${inputTokens}/${outputTokens} |`,
      );
      details.push(
        `### ${testCase.id}\n\n${testCase.note}.\n\n**Facts sent:** \`${JSON.stringify(sent)}\`\n\n**Title:** ${data.title}\n\n**Bio:** ${data.bio}\n\n**English:** ${data.bioEn}\n`,
      );
      console.log(`${ok ? "pass" : "FAIL"} ${testCase.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      rows.push(`| ${testCase.id} | ERROR | | | ${Date.now() - startedAt} | ${message} |`);
      console.log(`ERROR ${testCase.id}: ${message}`);
    }
  }

  mkdirSync("evals/results", { recursive: true });
  writeFileSync(
    "evals/results/profiles.md",
    [
      `# Profile text eval`,
      ``,
      `Model \`${model}\`, prompt \`${profileTextPrompt.version}\`, ${new Date().toISOString().slice(0, 10)}.`,
      `Passed the automatic checks: **${passed} of ${cases.length}**.`,
      ``,
      `| Case | Result | Invented numbers | Contact details | ms | Tokens in/out |`,
      `|---|---|---|---|---|---|`,
      ...rows,
      ``,
      `## Texts for review`,
      ``,
      ...details,
    ].join("\n"),
  );

  console.log(`\n${passed} of ${cases.length} passed. See evals/results/profiles.md`);
}

void main();
