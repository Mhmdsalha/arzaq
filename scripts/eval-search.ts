import { readFileSync, writeFileSync } from "node:fs";

import type { Region } from "@prisma/client";

import { aiSettings, type AiSettings } from "@/lib/ai/config";
import { prisma } from "@/lib/prisma";
import { getPublicProviders } from "@/services/profile.service";
import { resetProviderIndex } from "@/services/search/provider-index";
import { searchProviders } from "@/services/search/provider-search";

/**
 * Measures search on evals/search.jsonl against the demo data (npm run db:seed:demo).
 * Three systems on the same phrases: the old search (text contains the whole phrase), the new
 * search with keywords only (AI off), and the new search with meaning (Gemini embeddings).
 *
 * A result is right when the provider has the skill the phrase asks for and, if the phrase names
 * a place, works there (home region or service area). When no provider has that skill in that
 * place, the skill alone counts.
 *
 *   npm run eval:search             phrases already asked come from the cache
 *   npm run eval:search -- --fresh  empties the phrase cache first, to time real AI calls
 */

type EvalCase = {
  id: number;
  split: "tune" | "test";
  query: string;
  skill: string;
  region: Region | null;
  style: string;
  /** Why a label was corrected by hand, if it was. */
  note?: string;
};

type SystemName = "old" | "keywords" | "meaning";
type Outcome = { rank: number | null; ms: number; top: string[] };

const TOP = 10;
// Gemini's free plan allows 100 embeddings a minute; new phrases are spaced out to stay under it.
const AI_SPACING_MS = 700;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const cases: EvalCase[] = readFileSync("evals/search.jsonl", "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const base = aiSettings();

  if (!base.geminiApiKey) {
    throw new Error("GEMINI_API_KEY is not set.");
  }

  const fresh = process.argv.includes("--fresh");

  if (fresh) {
    await prisma.searchQueryEmbedding.deleteMany();
  }

  const off: AiSettings = { ...base, enabledFeatures: new Set() };
  const on: AiSettings = { ...base, enabledFeatures: new Set(["SEARCH"]) };

  const providers = await prisma.user.findMany({
    where: { accountType: "PROVIDER" },
    select: {
      id: true,
      profile: {
        select: {
          region: true,
          serviceAreas: true,
          skills: { select: { skill: { select: { name: true } } } },
        },
      },
    },
  });
  const facts = new Map(
    providers.map((provider) => [
      provider.id,
      {
        skills: new Set(provider.profile?.skills.map((item) => item.skill.name) ?? []),
        regions: new Set<Region>(
          provider.profile ? [provider.profile.region, ...provider.profile.serviceAreas] : [],
        ),
      },
    ]),
  );

  const isRight = (id: string, target: EvalCase, strictPlace: boolean) => {
    const provider = facts.get(id);
    return Boolean(
      provider?.skills.has(target.skill) &&
      (!strictPlace || !target.region || provider.regions.has(target.region)),
    );
  };

  const results = new Map<SystemName, Map<number, Outcome>>([
    ["old", new Map()],
    ["keywords", new Map()],
    ["meaning", new Map()],
  ]);
  const skipped: EvalCase[] = [];
  const placeRelaxed = new Set<number>();

  // Warm the index once so the first phrase is not charged for loading it.
  resetProviderIndex();
  await searchProviders({ q: "تجربة" }, { clientKey: "eval-warmup", settings: off });

  for (const target of cases) {
    const anyWithSkill = [...facts.keys()].some((id) => isRight(id, target, false));

    if (!anyWithSkill) {
      skipped.push(target);
      continue;
    }

    const strictPlace = [...facts.keys()].some((id) => isRight(id, target, true));

    if (target.region && !strictPlace) {
      placeRelaxed.add(target.id);
    }

    const score = (ids: string[], ms: number): Outcome => {
      const index = ids.slice(0, TOP).findIndex((id) => isRight(id, target, strictPlace));
      return {
        rank: index === -1 ? null : index + 1,
        ms,
        top: ids.slice(0, 3).map((id) => [...(facts.get(id)?.skills ?? [])].join("، ")),
      };
    };

    let started = Date.now();
    const old = await getPublicProviders({ q: target.query });
    results.get("old")!.set(
      target.id,
      score(
        old.items.map((item) => item.id),
        Date.now() - started,
      ),
    );

    started = Date.now();
    const keywords = await searchProviders(
      { q: target.query },
      { clientKey: `eval-${target.id}`, settings: off },
    );
    results.get("keywords")!.set(
      target.id,
      score(
        keywords.items.map((item) => item.id),
        Date.now() - started,
      ),
    );

    started = Date.now();
    const meaning = await searchProviders(
      { q: target.query },
      { clientKey: `eval-${target.id}`, settings: on },
    );
    const meaningMs = Date.now() - started;
    results.get("meaning")!.set(
      target.id,
      score(
        meaning.items.map((item) => item.id),
        meaningMs,
      ),
    );

    if (!meaning.usedAi) {
      console.warn(`#${target.id}: the AI was not used`);
    }

    if (fresh) {
      await sleep(AI_SPACING_MS);
    }
  }

  const report = buildReport(cases, results, skipped, placeRelaxed, fresh);
  writeFileSync("evals/results/search.md", report, "utf8");
  console.log(report.split("\n## ")[0]);
}

function metrics(outcomes: Outcome[]) {
  const hits = outcomes.filter((outcome) => outcome.rank !== null && outcome.rank <= 3).length;
  const mrr =
    outcomes.reduce((sum, outcome) => sum + (outcome.rank ? 1 / outcome.rank : 0), 0) /
    Math.max(outcomes.length, 1);
  const times = outcomes.map((outcome) => outcome.ms).sort((a, b) => a - b);
  const p95 = times[Math.min(times.length - 1, Math.ceil(times.length * 0.95) - 1)] ?? 0;

  return {
    hitAt3: outcomes.length ? (100 * hits) / outcomes.length : 0,
    mrr,
    p95,
    count: outcomes.length,
  };
}

function buildReport(
  cases: EvalCase[],
  results: Map<SystemName, Map<number, Outcome>>,
  skipped: EvalCase[],
  placeRelaxed: Set<number>,
  fresh: boolean,
) {
  const labels: Record<SystemName, string> = {
    old: "البحث القديم (النص يحتوي العبارة كاملة)",
    keywords: "الجديد بالكلمات فقط (الـ AI مطفأ)",
    meaning: "الجديد بالكلمات والمعنى (Gemini)",
  };
  const rows = (split: "tune" | "test" | "all") =>
    (Object.keys(labels) as SystemName[]).map((system) => {
      const outcomes = cases
        .filter((item) => split === "all" || item.split === split)
        .flatMap((item) => results.get(system)!.get(item.id) ?? []);
      const m = metrics(outcomes);
      return `| ${labels[system]} | ${m.hitAt3.toFixed(0)}% | ${m.mrr.toFixed(2)} | ${m.p95} ms | ${m.count} |`;
    });
  const styles = [...new Set(cases.map((item) => item.style))];
  const styleRows = styles.map((style) => {
    const cells = (Object.keys(labels) as SystemName[]).map((system) => {
      const outcomes = cases
        .filter((item) => item.style === style && item.split === "test")
        .flatMap((item) => results.get(system)!.get(item.id) ?? []);
      return `${metrics(outcomes).hitAt3.toFixed(0)}%`;
    });
    return `| ${style} | ${cells.join(" | ")} |`;
  });
  const misses = (split: "tune" | "test") =>
    cases
      .filter((item) => item.split === split)
      .filter((item) => {
        const outcome = results.get("meaning")!.get(item.id);
        return outcome && (outcome.rank === null || outcome.rank > 3);
      })
      .map((item) => {
        const outcome = results.get("meaning")!.get(item.id)!;
        return `| ${item.id} | ${item.query} | ${item.skill}${item.region ? ` · ${item.region}` : ""} | ${outcome.rank ?? "—"} | ${outcome.top.join(" / ") || "—"} |`;
      });
  const header = "| النظام | Hit@3 | MRR | p95 | عدد |\n|---|---|---|---|---|";

  return `# تقييم البحث الذكي

${cases.length} عبارة كتبها نموذج (\`openai/gpt-oss-120b\`) بلهجة غزة، لكل منها المهارة المطلوبة. لم يرَ النموذج قاموس البحث.
مجموعة **test** (70%) لم تُستخدم لضبط أي وزن أو كلمة؛ **tune** (30%) هي المسموح النظر فيها.
بيانات التجربة: 150 مقدم خدمة من \`npm run db:seed:demo\`.

النتيجة صحيحة إذا كان مقدم الخدمة يملك المهارة المطلوبة، ويعمل في المكان إن ذُكر مكان.
${skipped.length ? `استُبعدت ${skipped.length} عبارات لأن مهارتها بلا أي مقدم خدمة في البيانات.` : ""}
${cases.some((item) => item.note) ? `صُحح يدوياً قبل أي قياس ${cases.filter((item) => item.note).length} تسميات: النموذج وضع مكاناً لعبارات لا تذكر أي مكان، فأُزيل.` : ""}
${placeRelaxed.size ? `في ${placeRelaxed.size} عبارات لا يوجد مقدم بالمهارة في المكان المذكور، فاحتُسبت المهارة وحدها.` : ""}

### test

${header}
${rows("test").join("\n")}

### tune

${header}
${rows("tune").join("\n")}

### الكل

${header}
${rows("all").join("\n")}

${fresh ? "الزمن داخل السيرفر لعبارات جديدة غير مخزنة، ويشمل طلب Gemini لكل عبارة." : "الزمن من تشغيل والعبارات مخزنة مسبقاً، فلا يشمل طلب Gemini. القياس الحقيقي بـ `--fresh`."}

## حسب نوع العبارة (test)

| النوع | القديم | كلمات فقط | كلمات ومعنى |
|---|---|---|---|
${styleRows.join("\n")}

problem: يصف المشكلة دون اسم الخدمة · place: اسم الخدمة ومكان · urgent: مستعجل · short: كلمتان أو ثلاث

## ما أخطأه البحث الجديد (tune)

| # | العبارة | المطلوب | الترتيب | مهارات أول 3 نتائج |
|---|---|---|---|---|
${misses("tune").join("\n") || "| — | — | — | — | — |"}

## ما أخطأه البحث الجديد (test)

| # | العبارة | المطلوب | الترتيب | مهارات أول 3 نتائج |
|---|---|---|---|---|
${misses("test").join("\n") || "| — | — | — | — | — |"}
`;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
