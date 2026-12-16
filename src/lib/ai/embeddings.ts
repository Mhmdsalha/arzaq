import { z } from "zod";

import { AiError } from "@/lib/ai/client";

/**
 * Turns text into vectors with Gemini's embedding API, for search by meaning. Groq has no
 * embeddings, so this is the only Gemini call in the project. Vectors come back at unit length, so
 * the dot product of two of them is their cosine similarity.
 */

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";
export const EMBEDDING_DIMENSIONS = 768;
/** Gemini accepts at most 100 texts in one batch request. */
export const MAX_BATCH = 100;
const MAX_ATTEMPTS = 2;

/** Documents are provider profiles; queries are what people type into search. */
export type EmbeddingKind = "document" | "query";

export type EmbeddingRequest = {
  apiKey: string;
  model: string;
  texts: string[];
  kind: EmbeddingKind;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

const replySchema = z.object({
  embeddings: z.array(z.object({ values: z.array(z.number()).min(1) })),
});

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function embedTexts(request: EmbeddingRequest): Promise<Float32Array[]> {
  if (request.texts.length === 0) {
    return [];
  }

  if (request.texts.length > MAX_BATCH) {
    throw new Error(`At most ${MAX_BATCH} texts per request`);
  }

  const fetchImpl = request.fetchImpl ?? fetch;
  const sleep = request.sleep ?? defaultSleep;
  const signal = AbortSignal.timeout(request.timeoutMs);
  const taskType = request.kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT";
  const body = JSON.stringify({
    requests: request.texts.map((text) => ({
      model: `models/${request.model}`,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality: EMBEDDING_DIMENSIONS,
    })),
  });

  for (let attempt = 1; ; attempt += 1) {
    let response: Response;

    try {
      response = await fetchImpl(`${GEMINI_URL}/${request.model}:batchEmbedContents`, {
        method: "POST",
        headers: { "x-goog-api-key": request.apiKey, "Content-Type": "application/json" },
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

    // Gemini's free quota resets by the minute or the day; waiting here would only slow search.
    if (response.status === 429) {
      throw new AiError("rate_limited");
    }

    if (response.status >= 500 && attempt < MAX_ATTEMPTS) {
      await sleep(500);
      continue;
    }

    if (!response.ok) {
      throw new AiError("upstream_error", `status ${response.status}`);
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch {
      throw new AiError(signal.aborted ? "timeout" : "bad_response", "reply is not JSON");
    }

    const parsed = replySchema.safeParse(payload);

    if (!parsed.success || parsed.data.embeddings.length !== request.texts.length) {
      throw new AiError("bad_response", "unexpected reply shape");
    }

    return parsed.data.embeddings.map((embedding) => unitVector(embedding.values));
  }
}

export function unitVector(values: ArrayLike<number>): Float32Array {
  const vector = Float32Array.from(values as ArrayLike<number>);
  let length = 0;

  for (const value of vector) {
    length += value * value;
  }

  length = Math.sqrt(length);

  if (length > 0) {
    for (let index = 0; index < vector.length; index += 1) {
      vector[index] /= length;
    }
  }

  return vector;
}

export function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const length = Math.min(a.length, b.length);

  for (let index = 0; index < length; index += 1) {
    sum += a[index] * b[index];
  }

  return sum;
}

/** Stored as 4-byte floats: 3 KB a vector instead of 6 KB as a Postgres float8 array. */
export function vectorToBytes(vector: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(vector.length * 4);
  const view = new DataView(bytes.buffer);

  vector.forEach((value, index) => view.setFloat32(index * 4, value, true));

  return bytes;
}

export function bytesToVector(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vector = new Float32Array(Math.floor(bytes.byteLength / 4));

  for (let index = 0; index < vector.length; index += 1) {
    vector[index] = view.getFloat32(index * 4, true);
  }

  return vector;
}
