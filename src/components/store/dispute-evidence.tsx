"use client";

import { ImagePlus, Loader2, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { uploadDisputeEvidenceImage } from "@/lib/upload-image";

const MAX_PICTURES = 3;

/**
 * Up to three pictures for a dispute, uploaded when picked. The parent gets the storage keys;
 * the pictures stay private.
 */
export function EvidencePicker({
  keys,
  onChange,
  disabled,
}: {
  keys: string[];
  onChange: (keys: string[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);

  async function pick(files: FileList | null) {
    const chosen = Array.from(files ?? []).slice(0, MAX_PICTURES - keys.length);

    if (chosen.length === 0) {
      return;
    }

    setIsUploading(true);
    const added: string[] = [];

    try {
      for (const file of chosen) {
        added.push(await uploadDisputeEvidenceImage(file));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر رفع الصورة، حاول مرة أخرى");
    } finally {
      onChange([...keys, ...added]);
      setIsUploading(false);

      if (input.current) {
        input.current.value = "";
      }
    }
  }

  return (
    <div className="grid gap-2">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        aria-label="أرفق صوراً"
        onChange={(event) => void pick(event.target.files)}
      />
      {keys.length > 0 ? (
        <ul className="flex flex-wrap gap-2 text-xs">
          {keys.map((key, index) => (
            <li
              key={key}
              className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700"
            >
              صورة {index + 1}
              <button
                type="button"
                aria-label={`إزالة الصورة ${index + 1}`}
                disabled={disabled}
                onClick={() => onChange(keys.filter((item) => item !== key))}
                className="rounded-full p-0.5 hover:bg-slate-200"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {keys.length < MAX_PICTURES ? (
        <Button
          type="button"
          variant="secondary"
          className="h-10"
          disabled={disabled || isUploading}
          onClick={() => input.current?.click()}
        >
          {isUploading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ImagePlus className="size-4" />
          )}
          أرفق صوراً (اختياري، حتى {MAX_PICTURES})
        </Button>
      ) : null}
    </div>
  );
}

/** Links to a side's dispute pictures, opened through the protected route. */
export function EvidenceLinks({
  orderId,
  side,
  count,
  className,
}: {
  orderId: string;
  side: "buyer" | "seller";
  count: number;
  className?: string;
}) {
  if (count === 0) {
    return null;
  }

  return (
    <span className={className}>
      الصور:{" "}
      {Array.from({ length: count }, (_, index) => (
        <a
          key={index}
          href={`/api/dispute-evidence/${orderId}/${side}/${index}`}
          target="_blank"
          rel="noreferrer"
          className="mx-1 font-semibold underline"
        >
          {index + 1}
        </a>
      ))}
    </span>
  );
}
