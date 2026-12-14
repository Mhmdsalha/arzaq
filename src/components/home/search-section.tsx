import { Search } from "lucide-react";
import Form from "next/form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { regions } from "@/mock/regions";

export function SearchSection() {
  return (
    <section className="bg-slate-50 py-8">
      <div className="container-responsive">
        <Form
          action="/jobs"
          role="search"
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[1fr_220px_auto]"
        >
          <div className="relative">
            <Search className="absolute right-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
            <Input
              name="q"
              type="search"
              maxLength={200}
              aria-label="ابحث في الطلبات"
              placeholder="ما الخدمة أو المهارة التي تبحث عنها؟"
              className="h-12 pr-11 text-base"
            />
          </div>
          <select
            name="region"
            aria-label="المنطقة"
            defaultValue="all"
            suppressHydrationWarning
            className="h-12 rounded-xl border-slate-200 text-base focus:border-primary focus:ring-primary"
          >
            <option value="all">كل المناطق</option>
            {regions.map((region) => (
              <option key={region.value} value={region.value}>
                {region.label}
              </option>
            ))}
          </select>
          <Button type="submit" size="lg" className="h-12 w-full md:w-auto">
            ابحث الآن
          </Button>
        </Form>
      </div>
    </section>
  );
}
