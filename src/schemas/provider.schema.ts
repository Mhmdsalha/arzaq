import { z } from "zod";

const regionValues = [
  "NORTH_GAZA",
  "GAZA_CITY",
  "CENTRAL",
  "KHAN_YOUNIS",
  "RAFAH",
  "ONLINE",
] as const;

/** Reads the address bar. A wrong value is ignored on its own and does not drop the others. */
export const providerFiltersSchema = z
  .object({
    q: z.string().trim().max(200).optional().catch(undefined),
    region: z.enum(regionValues).optional().catch(undefined),
    category: z.string().trim().max(50).optional().catch(undefined),
    trusted: z.literal("true").optional().catch(undefined),
    page: z.coerce.number().int().min(1).max(1000).catch(1),
  })
  .transform(({ trusted, ...filters }) => ({ ...filters, trustedOnly: trusted === "true" }));
