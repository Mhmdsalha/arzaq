"use client";

import { useEffect, useState } from "react";

import { SearchInput } from "@/components/shared/search-input";

export function JobSearch({
  value: initialValue = "",
  onSearch,
  placeholder = "ابحث بعنوان الطلب أو المهارة...",
}: {
  value?: string;
  onSearch: (value: string) => void;
  placeholder?: string;
}) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    // Nothing typed yet: do not navigate, it would drop the page number from the address.
    if (value === initialValue) {
      return;
    }

    const timeout = window.setTimeout(() => onSearch(value), 300);
    return () => window.clearTimeout(timeout);
  }, [initialValue, onSearch, value]);

  return (
    <SearchInput value={value} onChange={setValue} placeholder={placeholder} />
  );
}
