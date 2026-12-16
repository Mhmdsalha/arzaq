import { z } from "zod";

import { generateStructured } from "@/lib/ai/generate";
import { prisma } from "@/lib/prisma";
import { decideSuggestion } from "@/services/ai-suggestion.service";
import { profileTextPrompt, type ProfileFacts } from "@/services/ai/profile-text";

export {
  buildProfileFacts,
  profileTextPrompt,
  profileTextSchema,
  type ProfileFacts,
  type ProfileText,
} from "@/services/ai/profile-text";

export function generateProfileText(userId: string, facts: ProfileFacts) {
  return generateStructured(profileTextPrompt, facts, { userId });
}

/** What the provider may save after editing. Same limits as the profile form. */
export const editedProfileTextSchema = z.object({
  title: z.string().trim().min(2, "العنوان قصير جداً").max(120, "العنوان المهني طويل جدًا"),
  bio: z.string().trim().min(10, "النبذة قصيرة جداً").max(500, "النبذة لا تتجاوز 500 حرف"),
  bioEn: z.string().trim().max(600, "النبذة الإنجليزية لا تتجاوز 600 حرف"),
});

export type ProfileTextDecision =
  | { decision: "ACCEPTED" }
  | { decision: "EDITED"; text: z.infer<typeof editedProfileTextSchema> }
  | { decision: "REJECTED" };

/**
 * Records the provider's decision and, when they keep the text, writes it to their profile in
 * the same transaction. Returns null when the suggestion is not theirs or was already decided.
 */
export function decideProfileText(
  userId: string,
  suggestionId: string,
  choice: ProfileTextDecision,
) {
  return prisma.$transaction(async (tx) => {
    const decided = await decideSuggestion(
      { userId, suggestionId, feature: "PROFILE_IMPROVER" },
      choice.decision === "EDITED"
        ? { decision: "EDITED", finalOutput: choice.text }
        : { decision: choice.decision },
      tx,
    );

    if (!decided) {
      return null;
    }

    if (!decided.finalOutput) {
      return { applied: false };
    }

    const text = editedProfileTextSchema.parse(decided.finalOutput);

    await tx.profile.update({
      where: { userId },
      data: { title: text.title, bio: text.bio, bioEn: text.bioEn || null },
    });

    return { applied: true };
  });
}
