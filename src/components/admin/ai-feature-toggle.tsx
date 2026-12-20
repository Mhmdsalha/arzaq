"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { setAiFeaturePausedAction } from "@/actions/ai-admin.actions";

export function AiFeatureToggle({ feature, paused }: { feature: string; paused: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const toggle = () => {
    setError(null);
    startTransition(async () => {
      const result = await setAiFeaturePausedAction(feature, !paused);

      if (!result.ok) {
        setError(result.message ?? "تعذّر الحفظ");
        return;
      }

      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={isPending}
        className={
          paused
            ? "inline-flex min-h-9 items-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
            : "inline-flex min-h-9 items-center gap-2 rounded-lg border border-red-400/40 px-3 text-xs font-bold text-red-200 hover:bg-red-500/10 disabled:opacity-60"
        }
      >
        {isPending ? <Loader2 className="size-3 animate-spin" /> : null}
        {paused ? "استئناف" : "إيقاف مؤقت"}
      </button>
      {error ? <p className="text-xs text-red-300">{error}</p> : null}
    </div>
  );
}
