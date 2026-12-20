import type { AiFeature } from "@prisma/client";
import type { z } from "zod";

import { AiError, requestCompletion } from "@/lib/ai/client";
import { isAiFeatureEnabled, type AiSettings } from "@/lib/ai/config";
import { currentAiSettings } from "@/lib/ai/switches";
import { buildMessages } from "@/lib/ai/messages";
import { reserveAiRequest } from "@/lib/ai/quota";
import { redactDeep } from "@/lib/ai/redact";
import { finishAiRequest } from "@/lib/ai/usage";

/** A prompt is versioned so every logged request says which wording produced it. */
export type AiPrompt<T> = {
  feature: AiFeature;
  /** Bump on any wording change, e.g. "profile-bio@2". */
  version: string;
  instructions: string;
  schema: z.ZodType<T>;
  maxOutputTokens?: number;
  temperature?: number;
  /** Use AI_FAST_MODEL instead of AI_TEXT_MODEL: for extraction, not for writing. */
  fast?: boolean;
  /** "low" for extraction: less thinking leaves room for the answer and is faster. */
  reasoningEffort?: "low" | "medium" | "high";
  /**
   * A feature's own check on the reply, after Zod. Returns why the reply is rejected, or null.
   * Used, for example, to refuse a profile text with a number the provider never gave.
   */
  check?: (data: T, sentInput: unknown) => string | null;
};

export type AiResult<T> = {
  data: T;
  /** The input as the model saw it, after contact details were removed. */
  sentInput: unknown;
  usageLogId: string;
};

type GenerateOptions = {
  userId: string | null;
  settings?: AiSettings;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

/**
 * The only way features call the AI. In order: check the feature switch, reserve quota, remove
 * contact details, call the model, check the reply against the schema, remove any contact
 * details the model wrote anyway, and log counts and timing.
 * Throws AiError. Callers catch it and fall back to the site without AI.
 */
export async function generateStructured<T>(
  prompt: AiPrompt<T>,
  input: unknown,
  options: GenerateOptions,
): Promise<AiResult<T>> {
  const settings = options.settings ?? (await currentAiSettings());

  if (!isAiFeatureEnabled(prompt.feature, settings) || !settings.apiKey) {
    throw new AiError("disabled");
  }

  const model = prompt.fast ? settings.fastModel : settings.model;
  const usageLogId = await reserveAiRequest({
    userId: options.userId,
    feature: prompt.feature,
    model,
    promptVersion: prompt.version,
    dailyRequestLimit: settings.dailyRequestLimit,
    userDailyLimit: settings.userDailyLimit,
  });

  const sentInput = redactDeep(input).value;
  const startedAt = Date.now();

  try {
    const result = await requestCompletion({
      apiKey: settings.apiKey,
      model,
      messages: buildMessages(prompt.instructions, sentInput),
      schema: prompt.schema,
      schemaName: prompt.version.replace(/[^A-Za-z0-9_-]/g, "_"),
      timeoutMs: settings.timeoutMs,
      maxOutputTokens: prompt.maxOutputTokens,
      temperature: prompt.temperature,
      reasoningEffort: prompt.reasoningEffort,
      fetchImpl: options.fetchImpl,
      sleep: options.sleep,
    });

    const data = redactDeep(result.data).value;
    const rejection = prompt.check?.(data, sentInput);

    if (rejection) {
      throw new AiError("failed_check", rejection);
    }

    await finishAiRequest(usageLogId, {
      status: "SUCCESS",
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      latencyMs: Date.now() - startedAt,
    });

    return { data, sentInput, usageLogId };
  } catch (error) {
    const aiError = error instanceof AiError ? error : new AiError("upstream_error");

    await finishAiRequest(usageLogId, {
      status: "FAILED",
      errorCode: aiError.code,
      latencyMs: Date.now() - startedAt,
    });

    throw aiError;
  }
}
