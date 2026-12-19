/**
 * Runs the review-themes and dispute-summary prompts on the cases in evals/summaries.json
 * against the real model, and writes evals/results/summaries.md for a person to read.
 * Checked automatically: the reply shape, quotes that are really in the reviews, invented
 * numbers and taking a side. Read by a person: anything said that the original does not say.
 *
 *   npm run eval:summaries
 *
 * Running it again replaces the outputs, so the hand review at the end must be done again.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { requestCompletion } from "../src/lib/ai/client";
import type { AiPrompt } from "../src/lib/ai/generate";
import { buildMessages } from "../src/lib/ai/messages";
import { redactDeep } from "../src/lib/ai/redact";
import {
  type DisputeFacts,
  type DisputeSummary,
  disputeSummaryPrompt,
} from "../src/services/ai/dispute-summary";
import {
  dropInstructionReviews,
  reviewThemesPrompt,
  withEveryReview,
  themeLabels,
} from "../src/services/ai/review-themes";
import { countThemes, sentence } from "../src/services/reviews/theme-counts";

type Cases = {
  reviews: Array<{ id: string; note: string; comments: string[] }>;
  disputes: Array<{ id: string; note: string; facts: DisputeFacts }>;
};

const apiKey = process.env.GROQ_API_KEY;
const textModel = process.env.AI_TEXT_MODEL || "openai/gpt-oss-120b";
const fastModel = process.env.AI_FAST_MODEL || "openai/gpt-oss-20b";

if (!apiKey) {
  console.error("GROQ_API_KEY is empty. Add it to .env first.");
  process.exit(1);
}

const cases: Cases = JSON.parse(readFileSync("evals/summaries.json", "utf8"));
// The free plan counts tokens a minute per model; a pause keeps each case under it.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run<T>(prompt: AiPrompt<T>, input: unknown) {
  const sent = redactDeep(input).value;
  const { data } = await requestCompletion({
    apiKey: apiKey!,
    model: prompt.fast ? fastModel : textModel,
    messages: buildMessages(prompt.instructions, sent),
    schema: prompt.schema,
    schemaName: prompt.version.replace(/[^A-Za-z0-9_-]/g, "_"),
    timeoutMs: 60_000,
    maxOutputTokens: prompt.maxOutputTokens,
    temperature: prompt.temperature,
    reasoningEffort: prompt.reasoningEffort,
  });
  const clean = redactDeep(data).value;

  return { data: clean, sent, rejection: prompt.check?.(clean, sent) ?? null };
}

async function main() {
  const out: string[] = [
    "# ملخصات التقييمات والنزاعات: تقييم يدوي",
    "",
    `النماذج: \`${textModel}\`. الإصدارات: \`${reviewThemesPrompt.version}\`، \`${disputeSummaryPrompt.version}\`. الحالات في [\`evals/summaries.json\`](../summaries.json).`,
    "",
    "الفحص الآلي يرفض: اقتباساً غير موجود في التقييم، رقماً غير موجود في النزاع، أو انحيازاً لطرف. ما بعده قرأه شخص.",
    "",
  ];

  for (const testCase of cases.reviews) {
    await sleep(20_000);
    const input = {
      reviews: testCase.comments.map((comment, index) => ({ id: `c${index + 1}`, comment })),
    };

    try {
      const result = await run(reviewThemesPrompt, input);
      const { sent, rejection } = result;
      const data = dropInstructionReviews(
        withEveryReview(result.data, sent as typeof input),
        sent as typeof input,
      );
      const byId = new Map(data.reviews.map((item) => [item.id, item.mentions]));

      out.push(`## ${testCase.id}: ${testCase.note}`, "");
      out.push(`الفحص الآلي: ${rejection ? `❌ ${rejection}` : "✅"}`, "");
      out.push("| التقييم كما أُرسل | ما قرأه النموذج |", "|---|---|");

      for (const review of (sent as typeof input).reviews) {
        const mentions = (byId.get(review.id) ?? [])
          .map(
            (mention) =>
              `${mention.positive ? "+" : "−"} ${themeLabels[mention.theme][mention.positive ? "positive" : "negative"]} «${mention.quote}»`,
          )
          .join("<br>");
        out.push(`| ${review.comment} | ${mentions || "—"} |`);
      }

      out.push("", "**ما يظهر في الصفحة:**", "");

      for (const item of countThemes(data.reviews.map((review) => review.mentions))) {
        out.push(`- ${sentence(item)} («${item.quote}»)`);
      }

      out.push("");
    } catch (error) {
      out.push(`## ${testCase.id}: ${testCase.note}`, "", `❌ فشل الطلب: ${String(error)}`, "");
    }
  }

  for (const testCase of cases.disputes) {
    await sleep(20_000);

    try {
      const { data, sent, rejection } = await run<DisputeSummary>(
        disputeSummaryPrompt,
        testCase.facts,
      );
      const facts = sent as DisputeFacts;
      const sections: Array<[keyof DisputeSummary, string]> = [
        ["buyerSays", "يقول المشتري"],
        ["sellerSays", "يقول البائع"],
        ["bothAgree", "يتفقان على"],
        ["inDispute", "موضع الخلاف"],
        ["notStated", "لم يذكره أي طرف"],
      ];

      out.push(`## ${testCase.id}: ${testCase.note}`, "");
      out.push(
        `الطلب: ${facts.order.item}، الكمية ${facts.order.quantity}، ${facts.order.totalShekels} شيكل، طُلب ${facts.order.orderedOn}، اعتراض ${facts.order.disputedOn}.`,
        "",
        `> **المشتري** (${facts.buyer.pictures} صور): ${facts.buyer.says}`,
        ">",
        `> **البائع** (${facts.seller.pictures} صور): ${facts.seller.says ?? "لم يرد بعد"}`,
        "",
        `الفحص الآلي: ${rejection ? `❌ ${rejection}` : "✅"}`,
        "",
      );

      for (const [key, title] of sections) {
        if (data[key].length > 0) {
          out.push(`**${title}:**`, ...data[key].map((point) => `- ${point}`), "");
        }
      }
    } catch (error) {
      out.push(`## ${testCase.id}: ${testCase.note}`, "", `❌ فشل الطلب: ${String(error)}`, "");
    }
  }

  mkdirSync("evals/results", { recursive: true });
  writeFileSync("evals/results/summaries.md", `${out.join("\n").trimEnd()}\n`);
  console.log("Wrote evals/results/summaries.md");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
