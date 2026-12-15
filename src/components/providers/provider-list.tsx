"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { JobSearch } from "@/components/jobs/job-search";
import { ProviderCard } from "@/components/providers/provider-card";
import { ProviderFilters, type ProviderFilterState } from "@/components/providers/provider-filters";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import type { Category, ProviderProfile } from "@/types/marketplace";

export function ProviderList({
  providers,
  categories,
  regions,
  filters,
  pagination,
}: {
  providers: ProviderProfile[];
  categories: Category[];
  regions: Array<{ value: string; label: string }>;
  filters: ProviderFilterState & { q: string };
  pagination: { page: number; total: number; totalPages: number };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Any new search or filter starts again from the first page.
  const updateParams = useCallback(
    (updates: Record<string, string | undefined>) => {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("page");

      for (const [key, value] of Object.entries(updates)) {
        if (!value || value === "all") {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      }

      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );
  const handleSearch = useCallback((q: string) => updateParams({ q }), [updateParams]);

  function handlePageChange(page: number) {
    updateParams({ page: page > 1 ? String(page) : undefined });
    document.getElementById("providers-results")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr] lg:gap-6">
      <ProviderFilters
        categories={categories}
        regions={regions}
        value={filters}
        onChange={(value) =>
          updateParams({
            region: value.region,
            category: value.category,
            trusted: value.trustedOnly ? "true" : undefined,
          })
        }
      />

      <section id="providers-results" className="scroll-mt-24 space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <JobSearch
            value={filters.q}
            onSearch={handleSearch}
            placeholder="ابحث بالاسم، المهارة أو المجال..."
          />
          <p className="mt-3 text-xs leading-relaxed text-slate-500 sm:text-sm">
            تم العثور على {pagination.total} مقدم خدمة.
            {pagination.totalPages > 1
              ? ` تظهر الصفحة ${pagination.page} من ${pagination.totalPages}.`
              : ""}
          </p>
        </div>

        {providers.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-2">
            {providers.map((provider) => (
              <ProviderCard key={provider.id} provider={provider} />
            ))}
          </div>
        ) : (
          <EmptyState title="لا يوجد أي مقدم خدمة مطابق للبحث" />
        )}

        <Pagination
          currentPage={pagination.page}
          totalPages={pagination.totalPages}
          onPageChange={handlePageChange}
        />
      </section>
    </div>
  );
}
