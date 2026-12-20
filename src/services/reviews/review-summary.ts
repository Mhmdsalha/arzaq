import { z } from "zod";

import { AiError } from "@/lib/ai/client";
import { type AiSettings, isAiFeatureEnabled } from "@/lib/ai/config";
import { currentAiSettings } from "@/lib/ai/switches";
import { generateStructured } from "@/lib/ai/generate";
import { prisma } from "@/lib/prisma";
import {
  dropInstructionReviews,
  reviewThemes,
  withEveryReview,
  type ReviewThemesInput,
  reviewThemesPrompt,
  type ThemeMention,
} from "@/services/ai/review-themes";
import { countThemes, type ThemeCount } from "@/services/reviews/theme-counts";

export { countThemes, type ThemeCount };

/** The summary shows once a provider has this many written reviews read by the AI. */
export const MIN_WRITTEN_REVIEWS = 5;
/** The latest written reviews the summary covers. */
const REVIEWS_COVERED = 100;
/** Reviews sent in one AI request. */
const BATCH = 10;

export type ReviewSummary = {
  /** Written reviews the counts are taken from. */
  reviewsRead: number;
  themes: ThemeCount[];
};

const storedThemes = z.array(
  z.object({ theme: z.enum(reviewThemes), positive: z.boolean(), quote: z.string() }),
);

function writtenReviews(receiverId: string) {
  return prisma.review.findMany({
    where: { receiverId, comment: { not: null }, NOT: { comment: "" } },
    orderBy: { createdAt: "desc" },
    take: REVIEWS_COVERED,
    select: {
      id: true,
      comment: true,
      insight: { select: { version: true, themes: true } },
    },
  });
}

/**
 * The summary, null until enough written reviews have been read, and whether some reviews still
 * wait to be read.
 */
export async function getReviewSummary(
  receiverId: string,
): Promise<{ summary: ReviewSummary | null; unread: number }> {
  const reviews = await writtenReviews(receiverId);
  const read: ThemeMention[][] = [];

  for (const review of reviews) {
    const themes =
      review.insight?.version === reviewThemesPrompt.version
        ? storedThemes.safeParse(review.insight.themes)
        : null;

    if (themes?.success) {
      read.push(themes.data);
    }
  }

  return {
    summary:
      read.length >= MIN_WRITTEN_REVIEWS
        ? { reviewsRead: read.length, themes: countThemes(read) }
        : null,
    unread: reviews.length - read.length,
  };
}

const running = new Set<string>();
/** After a failed read, the same provider's reviews wait this long, so visits don't retry. */
const RETRY_AFTER_MS = 10 * 60 * 1000;
const failedAt = new Map<string, number>();

/**
 * Reads written reviews that have no themes yet, in batches. Runs after the response, so a slow
 * or failed AI call never delays a page. Returns how many reviews were read.
 */
export async function readNewReviews(
  receiverId: string,
  options: { settings?: AiSettings; fetchImpl?: typeof fetch } = {},
): Promise<number> {
  const settings = options.settings ?? (await currentAiSettings());

  if (
    !isAiFeatureEnabled("REVIEW_SUMMARY", settings) ||
    running.has(receiverId) ||
    Date.now() - (failedAt.get(receiverId) ?? 0) < RETRY_AFTER_MS
  ) {
    return 0;
  }

  running.add(receiverId);
  let done = 0;

  try {
    const unread = (await writtenReviews(receiverId)).filter(
      (review) => review.insight?.version !== reviewThemesPrompt.version,
    );

    for (let start = 0; start < unread.length; start += BATCH) {
      const batch = unread.slice(start, start + BATCH).map((review) => ({
        id: review.id,
        comment: review.comment ?? "",
      }));
      const { data: reply, sentInput } = await generateStructured(
        reviewThemesPrompt,
        { reviews: batch },
        { userId: null, settings, fetchImpl: options.fetchImpl },
      );
      const sent = sentInput as ReviewThemesInput;
      const data = dropInstructionReviews(withEveryReview(reply, sent), sent);

      await prisma.$transaction(
        data.reviews.map((item) =>
          prisma.reviewInsight.upsert({
            where: { reviewId: item.id },
            create: {
              reviewId: item.id,
              version: reviewThemesPrompt.version,
              themes: item.mentions,
            },
            update: { version: reviewThemesPrompt.version, themes: item.mentions },
          }),
        ),
      );
      done += data.reviews.length;
    }
  } catch (error) {
    failedAt.set(receiverId, Date.now());

    if (error instanceof AiError) {
      console.warn(`Reading reviews failed: ${error.code} ${error.message}`);
    } else {
      console.error("Reading reviews failed", error);
    }
  } finally {
    running.delete(receiverId);
  }

  return done;
}

/** Tests start without remembered failures. */
export function resetReviewReading() {
  failedAt.clear();
  running.clear();
}
