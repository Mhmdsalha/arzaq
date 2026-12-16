/**
 * Arabic text normalisation for search. People type the same word many ways: with or without
 * hamza, with ة or ه, with diacritics or elongation, in Arabic or Latin digits.
 */

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;

export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(DIACRITICS, "")
    .replace(TATWEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// The article ال, alone or with an attached particle. A lone letter (و، ب، ل) is not removed
// here, because many words start with one: بلاط، بويه، لابتوب. See withoutParticle.
const PREFIXES = ["وبال", "وال", "بال", "لل", "كال", "فال", "ال"];
const PARTICLES = ["و", "ب", "ل", "ف", "ك"];

/** A rough stem: drops the article and a particle attached to it, keeping at least 3 letters. */
export function stemArabic(word: string): string {
  for (const prefix of PREFIXES) {
    if (word.startsWith(prefix) && word.length - prefix.length >= 3) {
      return word.slice(prefix.length);
    }
  }

  return word;
}

/** The word without one attached letter (بخانيونس → خانيونس), or null if it has none. */
export function withoutParticle(word: string): string | null {
  return PARTICLES.includes(word[0]) && word.length - 1 >= 3 ? word.slice(1) : null;
}

/** Normalised, stemmed words. */
export function searchTokens(text: string): string[] {
  return normalizeArabic(text).split(" ").filter(Boolean).map(stemArabic);
}

/** Words that carry no meaning for search, already normalised. */
export const STOP_WORDS = new Set(
  [
    "بدي",
    "بدو",
    "بدها",
    "كل",
    "شوي",
    "اشي",
    "بدنا",
    "ابغي",
    "اريد",
    "نريد",
    "محتاج",
    "محتاجين",
    "بحاجه",
    "حاجه",
    "بدور",
    "ادور",
    "عن",
    "في",
    "فيه",
    "من",
    "على",
    "علي",
    "الى",
    "الي",
    "مع",
    "او",
    "و",
    "يا",
    "اي",
    "شي",
    "حد",
    "حدا",
    "واحد",
    "وحده",
    "شخص",
    "انسان",
    "حدن",
    "يكون",
    "يعرف",
    "بعرف",
    "بيعرف",
    "يقدر",
    "يصلح",
    "يصلحلي",
    "يعملي",
    "يعمل",
    "يعملنا",
    "بيعمل",
    "يجي",
    "يجيني",
    "ييجي",
    "يساعدني",
    "يساعد",
    "لو",
    "سمحت",
    "سمحتو",
    "الله",
    "يعطيكم",
    "العافيه",
    "مين",
    "وين",
    "كيف",
    "هل",
    "عندي",
    "عنا",
    "عندنا",
    "لي",
    "الي",
    "انا",
    "احنا",
    "هاد",
    "هاي",
    "هذا",
    "هذه",
    "ممكن",
    "منطقه",
    "منطقة",
    "قريب",
    "جنب",
    "بالقرب",
    "كمان",
    "برضو",
    "شغل",
    "خدمه",
    "خدمات",
  ].map((word) => normalizeArabic(word)),
);
