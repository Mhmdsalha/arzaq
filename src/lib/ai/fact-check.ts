/**
 * Catches numbers a model made up. Every number in the generated text must also appear in the
 * facts it was given: years of experience, prices, hours. Number words count too, so "ثماني سنوات"
 * or "eight years" cannot slip through as words.
 */

// Each number word with its value. Null marks a vague amount ("dozens", "عشرات"): it is allowed
// only if the facts use the same word. "سنتين" (two years) passes when the facts say 2.
const NUMBER_WORDS = new Map<string, number | null>([
  ...words(2, "اثنان اثنين اثنتين سنتين سنتان عامين عامان two"),
  ...words(3, "ثلاث ثلاثة three"),
  ...words(4, "أربع أربعة four"),
  ...words(5, "خمس خمسة five"),
  ...words(6, "ست ستة six"),
  ...words(7, "سبع سبعة seven"),
  ...words(8, "ثمان ثماني ثمانية eight"),
  ...words(9, "تسع تسعة nine"),
  ...words(10, "عشر عشرة ten"),
  ...words(11, "eleven"),
  ...words(12, "twelve"),
  ...words(15, "fifteen"),
  ...words(20, "عشرين عشرون twenty"),
  ...words(30, "ثلاثين ثلاثون thirty"),
  ...words(40, "أربعين أربعون forty"),
  ...words(50, "خمسين خمسون fifty"),
  ...words(100, "مئة مائة hundred"),
  ...words(1000, "ألف thousand"),
  ...words(null, "عشرات مئات آلاف hundreds thousands dozen dozens decade decades"),
]);

function words(value: number | null, list: string): [string, number | null][] {
  return list.split(" ").map((word) => [word, value]);
}

// Arabic words often start with a one-letter prefix: و (and), ب (with), ل (for).
const PREFIXES = ["و", "ب", "ل"];

function latinDigits(text: string) {
  return text.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

/**
 * Numbers in the text, normalised: "1,500" and "1500" match. Times are kept whole ("8:00"), so
 * the 8 in a start time of 08:00 does not allow "8 years".
 */
export function extractNumbers(text: string): Set<string> {
  const numbers = new Set<string>();
  const withoutTimes = latinDigits(text)
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_time, hours: string, minutes: string) => {
      numbers.add(`${Number(hours)}:${minutes}`);
      return " ";
    })
    .replace(/(\d)[,٬](?=\d{3}\b)/g, "$1");

  for (const match of withoutTimes.matchAll(/\d+(?:[.٫]\d+)?/g)) {
    numbers.add(String(Number(match[0].replace("٫", "."))));
  }

  return numbers;
}

export function extractNumberWords(text: string): Set<string> {
  const words = new Set<string>();

  for (const token of text.toLowerCase().split(/[^\p{L}]+/u)) {
    if (NUMBER_WORDS.has(token)) {
      words.add(token);
      continue;
    }

    const prefix = PREFIXES.find((letter) => token.startsWith(letter));

    if (prefix && NUMBER_WORDS.has(token.slice(prefix.length))) {
      words.add(token.slice(prefix.length));
    }
  }

  return words;
}

/** Returns what the generated texts contain that the facts do not. Empty means the text passes. */
export function findInventedNumbers(generated: string[], facts: unknown): string[] {
  const source = JSON.stringify(facts);
  const allowedNumbers = extractNumbers(source);
  const allowedWords = extractNumberWords(source);
  const invented = new Set<string>();

  for (const text of generated) {
    for (const number of extractNumbers(text)) {
      if (!allowedNumbers.has(number)) {
        invented.add(number);
      }
    }

    for (const word of extractNumberWords(text)) {
      const value = NUMBER_WORDS.get(word);
      const sameNumber = value !== null && value !== undefined && allowedNumbers.has(String(value));

      if (!sameNumber && !allowedWords.has(word)) {
        invented.add(word);
      }
    }
  }

  return [...invented];
}
