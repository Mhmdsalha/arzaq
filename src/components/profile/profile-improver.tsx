"use client";

import { Check, CircleHelp, Loader2, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { decideProfileTextAction, suggestProfileTextAction } from "@/actions/ai-profile.actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import type { ScorePart } from "@/lib/profile-score";
import { cn } from "@/lib/utils";

type ProfileText = { title: string; bio: string; bioEn: string };

type ProfileImproverProps = {
  score: number;
  parts: ScorePart[];
  aiEnabled: boolean;
  current: ProfileText;
  pending: { id: string; text: ProfileText } | null;
};

const textareaClass =
  "w-full rounded-xl border border-input bg-white px-3 py-2 text-sm leading-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ProfileImprover({
  score,
  parts,
  aiEnabled,
  current,
  pending,
}: ProfileImproverProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notes, setNotes] = useState("");
  const [suggestion, setSuggestion] = useState(pending);
  const [draft, setDraft] = useState<ProfileText | null>(pending?.text ?? null);
  const questions = parts.filter((part) => part.question);

  function requestSuggestion() {
    startTransition(async () => {
      const result = await suggestProfileTextAction(notes);

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      setSuggestion({ id: result.suggestionId, text: result.text });
      setDraft(result.text);
    });
  }

  function decide(decision: "KEEP" | "REJECTED") {
    if (!suggestion || !draft) {
      return;
    }

    const edited =
      draft.title !== suggestion.text.title ||
      draft.bio !== suggestion.text.bio ||
      draft.bioEn !== suggestion.text.bioEn;

    startTransition(async () => {
      const result = await decideProfileTextAction(
        decision === "REJECTED"
          ? { suggestionId: suggestion.id, decision: "REJECTED" }
          : edited
            ? { suggestionId: suggestion.id, decision: "EDITED", text: draft }
            : { suggestionId: suggestion.id, decision: "ACCEPTED" },
      );

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(result.message);
      setSuggestion(null);
      setDraft(null);
      setNotes("");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-xl">اكتمال البروفايل</CardTitle>
          <span
            className={cn(
              "text-2xl font-bold",
              score >= 80 ? "text-primary-dark" : score >= 50 ? "text-amber-600" : "text-red-600",
            )}
          >
            {score}
            <span className="text-sm font-medium text-slate-500"> / 100</span>
          </span>
        </div>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-label="اكتمال البروفايل"
          aria-valuenow={score}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${score}%` }} />
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {questions.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-800">
              أكمل هذه المعلومات ليظهر بروفايلك أقوى:
            </p>
            <ul className="space-y-2">
              {questions.map((part) => (
                <li key={part.key}>
                  <a
                    href={`#${part.question!.fieldId}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 transition-colors hover:border-primary hover:bg-primary/5"
                  >
                    <span className="flex items-center gap-2">
                      <CircleHelp className="size-4 shrink-0 text-primary-dark" />
                      {part.question!.text}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">
                      +{part.max - part.points}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-primary-dark">بروفايلك مكتمل.</p>
        )}

        {aiEnabled && !suggestion ? (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <Sparkles className="size-4 text-primary-dark" />
              اكتب لي عنواناً ونبذة من معلوماتي
            </div>
            <p className="text-xs leading-6 text-slate-500">
              نكتب من المعلومات المحفوظة في بروفايلك فقط، بالعربية والإنجليزية. لن نضيف خبرة أو
              سعراً لم تذكره، ولن يتغير بروفايلك قبل موافقتك. اكتب سنوات الخبرة والسعر في حقولها
              بالنموذج واحفظها أولاً، فالأرقام تُؤخذ من هناك فقط.
            </p>
            <div className="grid gap-2">
              <Label htmlFor="improver-notes">معلومات إضافية تريد ذكرها (اختياري)</Label>
              <textarea
                id="improver-notes"
                className={cn(textareaClass, "min-h-20")}
                maxLength={500}
                placeholder="مثلاً: أعمل على تمديدات الطاقة الشمسية، وأحضر معي العدة كاملة"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
            <Button type="button" onClick={requestSuggestion} disabled={isPending}>
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              {isPending ? "جاري الكتابة..." : "اقترح وصفاً"}
            </Button>
          </div>
        ) : null}

        {suggestion && draft ? (
          <div className="space-y-4 rounded-2xl border border-primary/30 bg-primary/5 p-4">
            <div>
              <p className="font-semibold text-slate-900">الوصف المقترح</p>
              <p className="text-xs leading-6 text-slate-600">
                راجع النص وعدّله كما تريد قبل الحفظ. يُحفظ في بروفايلك فقط عند الضغط على «اعتماد».
              </p>
            </div>

            <Comparison
              label="العنوان المهني"
              before={current.title}
              id="suggested-title"
              value={draft.title}
              onChange={(title) => setDraft({ ...draft, title })}
            />
            <Comparison
              label="النبذة"
              before={current.bio}
              id="suggested-bio"
              multiline
              value={draft.bio}
              onChange={(bio) => setDraft({ ...draft, bio })}
            />
            <Comparison
              label="النبذة بالإنجليزية"
              before={current.bioEn}
              id="suggested-bio-en"
              multiline
              english
              value={draft.bioEn}
              onChange={(bioEn) => setDraft({ ...draft, bioEn })}
            />

            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => decide("KEEP")} disabled={isPending}>
                {isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Check className="size-4" />
                )}
                اعتماد وحفظ في بروفايلي
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => decide("REJECTED")}
                disabled={isPending}
              >
                <X className="size-4" />
                رفض الاقتراح
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Comparison({
  label,
  before,
  id,
  value,
  onChange,
  multiline = false,
  english = false,
}: {
  label: string;
  before: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  english?: boolean;
}) {
  const direction = english ? { dir: "ltr" as const, lang: "en" } : {};

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="space-y-1">
        <p className="text-xs font-semibold text-slate-500">{label}: الحالي</p>
        <p
          {...direction}
          className={cn(
            "min-h-11 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2 text-sm leading-7 text-slate-600",
            english && "text-left",
          )}
        >
          {before || <span className="text-slate-400">فارغ</span>}
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={id} className="text-xs font-semibold text-primary-dark">
          {label}: المقترح
        </Label>
        {multiline ? (
          <textarea
            id={id}
            {...direction}
            className={cn(textareaClass, "min-h-32", english && "text-left")}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <input
            id={id}
            className={cn(textareaClass, "min-h-11")}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>
    </div>
  );
}
