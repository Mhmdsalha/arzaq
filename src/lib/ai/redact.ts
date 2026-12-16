/**
 * Removes phone numbers, emails and chat links from text before it reaches an AI model, and from
 * what the model sends back. People in Gaza write numbers in Arabic or Latin digits, with spaces,
 * dashes or dots between groups, and with or without +970 / +972 / 00970.
 */

export const PHONE_PLACEHOLDER = "[رقم محذوف]";
export const EMAIL_PLACEHOLDER = "[بريد محذوف]";
export const LINK_PLACEHOLDER = "[رابط محذوف]";

const SEPARATOR = "[\\s\\-.()\\u00a0]";

const patterns: { regex: RegExp; placeholder: string; minDigits?: number }[] = [
  {
    // Chat links carry the number inside them.
    regex:
      /\b(?:https?:\/\/)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me)\/[^\s]*/gi,
    placeholder: LINK_PLACEHOLDER,
  },
  {
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    placeholder: EMAIL_PLACEHOLDER,
  },
  {
    // International: +970..., 00972...
    regex: new RegExp(`(?:\\+|\\b00)\\d(?:${SEPARATOR}*\\d){7,14}`, "g"),
    placeholder: PHONE_PLACEHOLDER,
    minDigits: 9,
  },
  {
    // Local: 059..., 056..., 08... Local numbers always start with 0.
    regex: new RegExp(`(?<!\\d)0(?:${SEPARATOR}*\\d){8,11}(?!\\d)`, "g"),
    placeholder: PHONE_PLACEHOLDER,
    minDigits: 9,
  },
  {
    // A mobile number written without its leading 0: 599123456.
    regex: /(?<!\d)5[69]\d{7}(?!\d)/g,
    placeholder: PHONE_PLACEHOLDER,
  },
];

/** Arabic-Indic and Persian digits to Latin. Each digit stays one character, so positions match. */
function latinDigits(text: string) {
  return text.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

export function redactContactInfo(text: string): { text: string; count: number } {
  let result = text;
  let count = 0;

  for (const { regex, placeholder, minDigits } of patterns) {
    const searchable = latinDigits(result);
    const ranges: [number, number][] = [];

    for (const match of searchable.matchAll(regex)) {
      if (minDigits && match[0].replace(/\D/g, "").length < minDigits) {
        continue;
      }

      ranges.push([match.index, match.index + match[0].length]);
    }

    // Replace from the end so earlier positions stay valid.
    for (const [start, end] of ranges.reverse()) {
      result = result.slice(0, start) + placeholder + result.slice(end);
      count += 1;
    }
  }

  return { text: result, count };
}

export function containsContactInfo(text: string) {
  return redactContactInfo(text).count > 0;
}

/** Applies redactContactInfo to every string inside a JSON-like value. */
export function redactDeep<T>(value: T): { value: T; count: number } {
  let count = 0;

  const visit = (item: unknown): unknown => {
    if (typeof item === "string") {
      const redacted = redactContactInfo(item);
      count += redacted.count;
      return redacted.text;
    }

    if (Array.isArray(item)) {
      return item.map(visit);
    }

    if (item && typeof item === "object") {
      return Object.fromEntries(Object.entries(item).map(([key, inner]) => [key, visit(inner)]));
    }

    return item;
  };

  return { value: visit(value) as T, count };
}
