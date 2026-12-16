import { Suspense } from "react";

import { ProviderList } from "@/components/providers/provider-list";
import { Skeleton } from "@/components/shared/Skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { createPageMetadata } from "@/lib/seo";
import { categories } from "@/mock/categories";
import { regions } from "@/mock/regions";
import { providerFiltersSchema } from "@/schemas/provider.schema";
import { getClientIP } from "@/lib/getClientIdentifier";
import { getPublicProviders } from "@/services/profile.service";
import { searchProviders } from "@/services/search/provider-search";

export const metadata = createPageMetadata({
  title: "مقدمو الخدمات في غزة",
  description:
    "ابحث عن مقدمي خدمات في غزة حسب المهارة والمنطقة: تصميم، برمجة، تدريس، إدخال بيانات، صيانة وخدمات ميدانية.",
  path: "/providers",
});

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ProvidersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main>
      <PageHeader
        title="مقدمو الخدمات"
        description="ابحث عن مصممين، مطورين، مدرسين، فنيين ومهارات محلية موثوقة."
        breadcrumbs={[{ label: "مقدمو الخدمات" }]}
      />
      <Suspense fallback={<ProvidersContentSkeleton />}>
        <ProvidersContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ProvidersContent({ searchParams }: { searchParams: SearchParams }) {
  const filters = providerFiltersSchema.parse(await searchParams);
  // A phrase goes through smart search; browsing without one keeps the newest first.
  const search = filters.q
    ? await searchProviders({ ...filters, q: filters.q }, { clientKey: await getClientIP() })
    : null;
  const { items, page, total, totalPages } = search ?? (await getPublicProviders(filters));
  const understood = search?.understood ?? null;

  return (
    <section className="container-responsive py-6 lg:py-8">
      <ProviderList
        providers={items}
        categories={categories}
        regions={regions}
        filters={{
          q: filters.q ?? "",
          region: filters.region ?? "all",
          category: filters.category ?? "all",
          trustedOnly: filters.trustedOnly,
        }}
        pagination={{ page, total, totalPages }}
        understood={understood}
      />
    </section>
  );
}

function ProvidersContentSkeleton() {
  return (
    <section className="container-responsive py-6 lg:py-8">
      <Skeleton className="mb-6 h-16 rounded-2xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <Skeleton key={index} className="h-56 rounded-2xl" />
        ))}
      </div>
    </section>
  );
}
