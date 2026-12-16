import { aiSettings } from "@/lib/ai/config";
import { prisma } from "@/lib/prisma";
import {
  getProviderIndex,
  resetProviderIndex,
  syncProfileEmbeddings,
} from "@/services/search/provider-index";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Embeds every provider profile whose text changed, one batch a minute to stay inside Gemini's
 * free per-minute limit. Search does the same on its own, so this only fills a new database faster.
 *
 *   npm run search:index
 */
async function main() {
  const settings = aiSettings();

  if (!settings.geminiApiKey) {
    throw new Error("GEMINI_API_KEY is not set.");
  }

  const index = await getProviderIndex(null);
  let total = 0;

  for (;;) {
    const embedded = await syncProfileEmbeddings(index.providers, settings);

    if (embedded === 0) break;
    total += embedded;
    console.log(`Embedded ${embedded} profiles.`);

    if (index.providers.every((provider) => provider.vector)) break;
    await sleep(61_000);
  }

  console.log(`Done: ${total} embedded, ${index.providers.length} providers in the index.`);
  resetProviderIndex();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
