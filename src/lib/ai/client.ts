import { z } from "zod";

/**
 * Talks to Groq's OpenAI-compatible chat API and returns JSON that matches a Zod schema.
 * No SDK: one fetch call is easy to test and adds no dependency.
 */

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MAX_ATTEMPTS = 2;
const MAX_RETRY_WAIT_MS = 5_000;

export type AiErrorCode =
  | "disabled"
  | "quota_exceeded"
  | "rate_limited"
  | "timeout"
  | "bad_response"
  | "failed_check"
  | "upstream_error";

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export type ChatMessage = { role: "system" | "user"; content: string };

export type CompletionRequest<T> = {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  /** Shown to the model as the name of the JSON shape. Letters, digits, _ and - only. */
  schemaName: string;
  timeoutMs: number;
  maxOutputTokens?: number;
  temperature?: number;
  /** How long gpt-oss thinks before answering. Its thinking counts as output tokens. */
  reasoningEffort?: "low" | "medium" | "high";
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

export type CompletionResult<T> = {
  data: T;
  inputTokens: number | null;
  outputTokens: number | null;
};

const completionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable() }),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
    })
    .optional(),
});

// Zod still checks these after the reply arrives. Leaving them out of the schema sent to the
// model avoids a 400 from a provider that does not support one of them in strict mode.
const UNSENT_KEYWORDS = new Set([
  "$schema",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
]);

export function toModelJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.map(strip);
    }

    if (node && typeof node === "object") {
      return Object.fromEntries(
        Object.entries(node)
          .filter(([key]) => !UNSENT_KEYWORDS.has(key))
          .map(([key, value]) => [key, strip(value)]),
      );
    }

    return node;
  };

  return strip(z.toJSONSchema(schema)) as Record<string, unknown>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function requestCompletion<T>(
  request: CompletionRequest<T>,
): Promise<CompletionResult<T>> {
  const fetchImpl = request.fetchImpl ?? fetch;
  const sleep = request.sleep ?? defaultSleep;
  // One deadline for every attempt together, so a retry never doubles the wait.
  const signal = AbortSignal.timeout(request.timeoutMs);

  const body = JSON.stringify({
    model: request.model,
    messages: request.messages,
    temperature: request.temperature ?? 0.3,
    max_completion_tokens: request.maxOutputTokens ?? 1_200,
    ...(request.reasoningEffort ? { reasoning_effort: request.reasoningEffort } : {}),
    response_format: {
      type: "json_schema",
      json_schema: {
        name: request.schemaName,
        strict: true,
        schema: toModelJsonSchema(request.schema),
      },
    },
  });

  for (let attempt = 1; ; attempt += 1) {
    let response: Response;

    try {
      response = await fetchImpl(GROQ_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${request.apiKey}`,
          "Content-Type": "application/json",
        },
        body,
        signal,
      });
    } catch (error) {
      if (signal.aborted) {
        throw new AiError("timeout");
      }

      if (attempt < MAX_ATTEMPTS) {
        await sleep(500);
        continue;
      }

      throw new AiError("upstream_error", error instanceof Error ? error.message : "network error");
    }

    if (response.status === 429) {
      const waitMs = Number(response.headers.get("retry-after") ?? "") * 1000;

      if (attempt < MAX_ATTEMPTS && waitMs > 0 && waitMs <= MAX_RETRY_WAIT_MS) {
        await sleep(waitMs);
        continue;
      }

      throw new AiError("rate_limited");
    }

    if (response.status >= 500) {
      if (attempt < MAX_ATTEMPTS) {
        await sleep(500);
        continue;
      }

      throw new AiError("upstream_error", `status ${response.status}`);
    }

    // The model's JSON did not validate, often because reasoning used up the token budget.
    // Another sample usually succeeds.
    if (response.status === 400 && (await errorCode(response)) === "json_validate_failed") {
      if (attempt < MAX_ATTEMPTS) {
        continue;
      }

      throw new AiError("bad_response", "json_validate_failed");
    }

    if (!response.ok) {
      // The body may echo part of the request, so only the status is kept.
      throw new AiError(
        response.status === 400 ? "bad_response" : "upstream_error",
        `status ${response.status}`,
      );
    }

    return parseCompletion(await readJson(response, signal), request.schema);
  }
}

async function errorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.clone().json()) as { error?: { code?: unknown } };
    return typeof body.error?.code === "string" ? body.error.code : null;
  } catch {
    return null;
  }
}

async function readJson(response: Response, signal: AbortSignal) {
  try {
    return await response.json();
  } catch {
    throw new AiError(signal.aborted ? "timeout" : "bad_response", "reply is not JSON");
  }
}

function parseCompletion<T>(payload: unknown, schema: z.ZodType<T>): CompletionResult<T> {
  const completion = completionSchema.safeParse(payload);

  if (!completion.success) {
    throw new AiError("bad_response", "unexpected reply shape");
  }

  const [choice] = completion.data.choices;

  if (choice.finish_reason === "length") {
    throw new AiError("bad_response", "reply was cut off");
  }

  let content: unknown;

  try {
    content = JSON.parse(choice.message.content ?? "");
  } catch {
    throw new AiError("bad_response", "content is not JSON");
  }

  const parsed = schema.safeParse(content);

  if (!parsed.success) {
    throw new AiError("bad_response", "content does not match the schema");
  }

  return {
    data: parsed.data,
    inputTokens: completion.data.usage?.prompt_tokens ?? null,
    outputTokens: completion.data.usage?.completion_tokens ?? null,
  };
}
