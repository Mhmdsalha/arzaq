import type { Region } from "@prisma/client";

import { normalizeArabic, STOP_WORDS, stemArabic, withoutParticle } from "@/lib/arabic";
import { onlineTerms, regionTerms, skillTerms, urgentTerms } from "@/services/search/vocabulary";

/** What a search phrase asks for, read with the vocabulary only (no AI). */
export type ParsedQuery = {
  /** Catalog skill names the phrase points to. */
  skills: string[];
  regions: Exclude<Region, "ONLINE">[];
  online: boolean;
  urgent: boolean;
  /** Stemmed words left after the vocabulary and filler words were taken out. */
  terms: string[];
};

type Meaning =
  | { kind: "skill"; skill: string }
  | { kind: "region"; region: Exclude<Region, "ONLINE"> }
  | { kind: "online" }
  | { kind: "urgent" };

type Entry = { words: string[]; meaning: Meaning };

/** Normalised, stemmed words. Filler words are dropped before and after stemming. */
export function queryWords(text: string): string[] {
  return normalizeArabic(text)
    .split(" ")
    .filter((word) => word && !STOP_WORDS.has(word))
    .map(stemArabic)
    .filter((word) => !STOP_WORDS.has(word));
}

/** Whether a query word is the vocabulary word, allowing short endings: سباك → سباكه، سباكين. */
export function wordMatches(queryWord: string, term: string): boolean {
  const bare = withoutParticle(queryWord);

  return matchesForm(queryWord, term) || (bare !== null && matchesForm(bare, term));
}

function matchesForm(word: string, term: string): boolean {
  if (word === term) {
    return true;
  }

  return term.length >= 4 && word.startsWith(term) && word.length - term.length <= 2;
}

function buildEntries(): Entry[] {
  const entries: Entry[] = [];
  const add = (term: string, meaning: Meaning) => {
    const words = queryWords(term);

    if (words.length > 0) {
      entries.push({ words, meaning });
    }
  };

  for (const [skill, terms] of Object.entries(skillTerms)) {
    add(skill, { kind: "skill", skill });
    terms.forEach((term) => add(term, { kind: "skill", skill }));
  }

  for (const [region, terms] of Object.entries(regionTerms)) {
    terms.forEach((term) =>
      add(term, { kind: "region", region: region as Exclude<Region, "ONLINE"> }),
    );
  }

  onlineTerms.forEach((term) => add(term, { kind: "online" }));
  urgentTerms.forEach((term) => add(term, { kind: "urgent" }));

  // Longer phrases first, so «شمال غزه» wins over «غزه» and «تصوير منتجات» over «تصوير».
  return entries.sort((a, b) => b.words.length - a.words.length);
}

let entries: Entry[] | null = null;

/** Every vocabulary entry found in the words, longest first; each word is used once. */
export function findMeanings(words: string[]): { meanings: Meaning[]; rest: string[] } {
  entries ??= buildEntries();
  const used = new Array<boolean>(words.length).fill(false);
  const meanings: Meaning[] = [];

  for (const entry of entries) {
    const size = entry.words.length;

    for (let start = 0; start + size <= words.length; start += 1) {
      const fits = entry.words.every(
        (term, offset) => !used[start + offset] && wordMatches(words[start + offset], term),
      );

      if (fits) {
        meanings.push(entry.meaning);
        used.fill(true, start, start + size);
      }
    }
  }

  return { meanings, rest: words.filter((_, index) => !used[index]) };
}

export function parseQuery(text: string): ParsedQuery {
  const { meanings, rest } = findMeanings(queryWords(text));
  const skills = new Set<string>();
  const regions = new Set<Exclude<Region, "ONLINE">>();

  for (const meaning of meanings) {
    if (meaning.kind === "skill") skills.add(meaning.skill);
    if (meaning.kind === "region") regions.add(meaning.region);
  }

  return {
    skills: [...skills],
    regions: [...regions],
    online: meanings.some((meaning) => meaning.kind === "online"),
    urgent: meanings.some((meaning) => meaning.kind === "urgent"),
    terms: [...new Set(rest.filter((word) => word.length >= 2))],
  };
}

/** Skills a provider's own words point to, such as «سباك» in a title, besides chosen skills. */
export function skillsInText(text: string): string[] {
  const { meanings } = findMeanings(queryWords(text));

  return [
    ...new Set(meanings.flatMap((meaning) => (meaning.kind === "skill" ? [meaning.skill] : []))),
  ];
}
