/**
 * Checks that GROQ_API_KEY and AI_TEXT_MODEL work: one small request in strict JSON mode.
 * Sends a made-up sentence, no user data, and writes nothing to the database.
 *
 *   npm run ai:check
 */
import { z } from "zod";

import { requestCompletion } from "../src/lib/ai/client";
import { buildMessages } from "../src/lib/ai/messages";

const apiKey = process.env.GROQ_API_KEY;
const model = process.env.AI_TEXT_MODEL || "openai/gpt-oss-120b";

if (!apiKey) {
  console.error("GROQ_API_KEY is empty. Add it to .env first.");
  process.exit(1);
}

const schema = z.object({
  service: z.string(),
  region: z.string().nullable(),
  urgent: z.boolean(),
});

const startedAt = Date.now();

requestCompletion({
  apiKey,
  model,
  messages: buildMessages(
    "Extract the requested service, the region in Gaza if one is named, and whether it is urgent.",
    { query: "بدي سباك ضروري في خانيونس، الحمام بيسرب مي" },
  ),
  schema,
  schemaName: "check",
  timeoutMs: 20_000,
})
  .then((result) => {
    console.log(`OK with ${model} in ${Date.now() - startedAt} ms`);
    console.log(result.data);
    console.log(`tokens: ${result.inputTokens} in, ${result.outputTokens} out`);
  })
  .catch((error: unknown) => {
    console.error(`Failed with ${model}:`, error instanceof Error ? error.message : error);
    process.exit(1);
  });
