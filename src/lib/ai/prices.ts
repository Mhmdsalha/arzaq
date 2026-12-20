/**
 * Groq's paid prices in US dollars per million tokens, from console.groq.com/docs/models as read
 * in December 2026. The free plan costs nothing; these show what the same use would cost on the
 * paid plan. Update them when Groq changes its prices.
 */
export const groqPrices: Record<string, { input: number; output: number }> = {
  "openai/gpt-oss-120b": { input: 0.33, output: 0.71 },
  "openai/gpt-oss-20b": { input: 0.17, output: 0.36 },
};

export const pricesCheckedOn = "ديسمبر 2026";

/** Dollars for the given tokens, or null for a model with no known price (such as Gemini). */
export function estimateCost(model: string, inputTokens: number, outputTokens: number) {
  const price = groqPrices[model];

  if (!price) {
    return null;
  }

  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
