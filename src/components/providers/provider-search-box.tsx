"use client";

import { Search, Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { regionLabels } from "@/constants/regions";
import type { SearchUnderstanding } from "@/services/search/provider-search";

/**
 * Searches on submit, not on every key: each new phrase may cost one AI call, and half-typed
 * phrases would waste them.
 */
export function ProviderSearchBox({
  value: initialValue,
  onSearch,
  understood,
}: {
  value: string;
  onSearch: (value: string) => void;
  understood?: SearchUnderstanding | null;
}) {
  const [value, setValue] = useState(initialValue);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSearch(value.trim());
  }

  const chips = understood
    ? [
        ...understood.skills,
        ...understood.regions.map((region) => regionLabels[region]),
        ...(understood.online ? ["عن بعد"] : []),
        ...(understood.urgent ? ["مستعجل"] : []),
      ]
    : [];

  return (
    <div>
      <form role="search" onSubmit={handleSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <Input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="اكتب ما تحتاجه بكلماتك: الحمام بيسرب مي في خانيونس"
            aria-label="ابحث عن مقدم خدمة"
            maxLength={200}
            className="h-12 pr-11 text-base"
            type="search"
          />
        </div>
        <Button type="submit" size="lg" className="h-12">
          بحث
        </Button>
      </form>
      {chips.length > 0 ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600 sm:text-sm">
          <Sparkles className="size-4 text-primary" aria-hidden />
          <span>فهمنا طلبك:</span>
          {chips.map((chip) => (
            <span
              key={chip}
              className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-primary-dark"
            >
              {chip}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}
