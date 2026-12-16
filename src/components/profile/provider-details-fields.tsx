"use client";

import type { Region } from "@prisma/client";
import type { FieldErrors, UseFormRegister } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { priceUnitLabels, priceUnitValues } from "@/constants/prices";
import { regionLabels } from "@/constants/regions";
import { dayLabels } from "@/lib/working-hours";
import { cn } from "@/lib/utils";
import type { ProfileInput } from "@/schemas/profile.schema";

/** Price, experience, areas and hours: the facts people compare providers on. */
export function ProviderDetailsFields({
  register,
  errors,
  homeRegion,
  serviceAreas,
  workingDays,
  onServiceAreasChange,
  onWorkingDaysChange,
}: {
  register: UseFormRegister<ProfileInput>;
  errors: FieldErrors<ProfileInput>;
  homeRegion: Region;
  serviceAreas: Region[];
  workingDays: number[];
  onServiceAreasChange: (areas: Region[]) => void;
  onWorkingDaysChange: (days: number[]) => void;
}) {
  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  return (
    <fieldset className="space-y-5 rounded-2xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-bold text-slate-800">السعر والخبرة وأوقات العمل</legend>
      <p className="text-xs leading-6 text-slate-500">
        كلها اختيارية، لكنها تساعد العملاء على المقارنة وتظهر في بطاقتك.
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="priceMin" label="السعر يبدأ من (₪)" error={errors.priceMin?.message}>
          <Input
            id="priceMin"
            inputMode="decimal"
            dir="ltr"
            placeholder="50"
            {...register("priceMin")}
          />
        </Field>
        <Field id="priceMax" label="إلى (اختياري)" error={errors.priceMax?.message}>
          <Input
            id="priceMax"
            inputMode="decimal"
            dir="ltr"
            placeholder="80"
            {...register("priceMax")}
          />
        </Field>
        <Field id="priceUnit" label="الوحدة" error={errors.priceUnit?.message}>
          <select id="priceUnit" className={selectClass} {...register("priceUnit")}>
            <option value="">اختر</option>
            {priceUnitValues.map((unit) => (
              <option key={unit} value={unit}>
                {priceUnitLabels[unit]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field id="yearsExperience" label="سنوات الخبرة" error={errors.yearsExperience?.message}>
        <Input
          id="yearsExperience"
          inputMode="numeric"
          dir="ltr"
          className="sm:max-w-40"
          placeholder="5"
          {...register("yearsExperience")}
        />
      </Field>

      <div id="serviceAreas" className="scroll-mt-24 space-y-2">
        <p className="text-sm font-medium text-slate-700">مناطق أخرى تخدمها</p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(regionLabels) as Region[])
            // Online work is the work mode, not a place.
            .filter((region) => region !== homeRegion && region !== "ONLINE")
            .map((region) => (
              <Chip
                key={region}
                selected={serviceAreas.includes(region)}
                onClick={() => onServiceAreasChange(toggle(serviceAreas, region))}
              >
                {regionLabels[region]}
              </Chip>
            ))}
        </div>
      </div>

      <div id="workingDays" className="scroll-mt-24 space-y-2">
        <p className="text-sm font-medium text-slate-700">أيام العمل</p>
        <div className="flex flex-wrap gap-2">
          {dayLabels.map((label, day) => (
            <Chip
              key={label}
              selected={workingDays.includes(day)}
              onClick={() => onWorkingDaysChange(toggle(workingDays, day))}
            >
              {label}
            </Chip>
          ))}
        </div>
      </div>

      {workingDays.length > 0 ? (
        <div className="grid gap-4 sm:max-w-sm sm:grid-cols-2">
          <Field id="workFrom" label="من الساعة" error={errors.workFrom?.message}>
            <Input id="workFrom" type="time" dir="ltr" {...register("workFrom")} />
          </Field>
          <Field id="workTo" label="إلى الساعة" error={errors.workTo?.message}>
            <Input id="workTo" type="time" dir="ltr" {...register("workTo")} />
          </Field>
        </div>
      ) : null}
    </fieldset>
  );
}

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "min-h-10 rounded-full border px-4 text-sm font-semibold transition",
        selected
          ? "border-primary bg-primary text-white"
          : "border-slate-200 bg-white text-slate-700 hover:border-primary/40",
      )}
    >
      {children}
    </button>
  );
}
