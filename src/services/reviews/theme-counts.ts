import {
  reviewThemes,
  type ReviewTheme,
  themeLabels,
  type ThemeMention,
} from "@/services/ai/review-themes";

/** Counting and wording of review themes. No database imports, so scripts and tests use it. */

export type ThemeCount = {
  theme: ReviewTheme;
  positive: boolean;
  count: number;
  /** One reviewer's own words, as an example. */
  quote: string;
};

/**
 * Adds up the themes over the reviews. Every count is a number of reviews, so «3 اشتكوا من
 * التأخير» means three different reviews said so. The example is the words most reviews used.
 */
export function countThemes(reviews: ThemeMention[][]): ThemeCount[] {
  const groups = new Map<string, { theme: ReviewTheme; positive: boolean; quotes: string[] }>();

  for (const mentions of reviews) {
    for (const mention of mentions) {
      const key = `${mention.theme}:${mention.positive}`;
      const group = groups.get(key) ?? {
        theme: mention.theme,
        positive: mention.positive,
        quotes: [],
      };

      group.quotes.push(mention.quote.trim());
      groups.set(key, group);
    }
  }

  return [...groups.values()]
    .map(({ theme, positive, quotes }) => ({
      theme,
      positive,
      count: quotes.length,
      quote: mostUsed(quotes),
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        Number(a.positive) - Number(b.positive) ||
        reviewThemes.indexOf(a.theme) - reviewThemes.indexOf(b.theme),
    );
}

/** The quote given most often; among equals, the shorter one. */
function mostUsed(quotes: string[]): string {
  const counts = new Map<string, number>();

  for (const quote of quotes) {
    counts.set(quote, (counts.get(quote) ?? 0) + 1);
  }

  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
}

/** «عميلان أشادا بجودة الشغل», «3 عملاء اشتكوا من التأخير عن الموعد». */
export function sentence(item: ThemeCount) {
  const label = themeLabels[item.theme][item.positive ? "positive" : "negative"];
  const [who, praised, complained] =
    item.count === 1
      ? ["عميل واحد", "أشاد", "اشتكى"]
      : item.count === 2
        ? ["عميلان", "أشادا", "اشتكيا"]
        : item.count <= 10
          ? [`${item.count} عملاء`, "أشادوا", "اشتكوا"]
          : [`${item.count} عميلاً`, "أشادوا", "اشتكوا"];

  return item.positive ? `${who} ${praised} ب${label}` : `${who} ${complained} من ${label}`;
}
