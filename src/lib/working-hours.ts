import { z } from "zod";

/** Gaza time. Providers enter their hours as they live them. */
export const WORKING_HOURS_TIME_ZONE = "Asia/Gaza";

export const dayLabels = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "اكتب الوقت بصيغة 08:00");

/** Stored in Profile.workingHours. Days run 0 (Sunday) to 6 (Saturday). */
export const workingHoursSchema = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    from: time,
    to: time,
  })
  .refine((value) => value.from < value.to, {
    message: "وقت النهاية يجب أن يكون بعد وقت البداية",
    path: ["to"],
  });

export type WorkingHours = z.infer<typeof workingHoursSchema>;

/** Reads the JSON column. Anything that does not match is treated as "not given". */
export function parseWorkingHours(value: unknown): WorkingHours | null {
  const parsed = workingHoursSchema.safeParse(value);

  return parsed.success ? { ...parsed.data, days: sortDays(parsed.data.days) } : null;
}

/** "الأحد إلى الخميس · 08:00–17:00" */
export function formatWorkingHours(hours: WorkingHours) {
  // The isolate keeps the times in reading order inside Arabic text.
  return `${formatDays(sortDays(hours.days))} · \u2066${hours.from}–${hours.to}\u2069`;
}

/** Whether `now` falls inside the hours, in Gaza time. */
export function isWithinWorkingHours(hours: WorkingHours, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: WORKING_HOURS_TIME_ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part("weekday"));
  const clock = `${part("hour")}:${part("minute")}`;

  return hours.days.includes(day) && clock >= hours.from && clock < hours.to;
}

function sortDays(days: number[]) {
  return [...new Set(days)].sort((a, b) => a - b);
}

function formatDays(days: number[]) {
  if (days.length === 7) {
    return "كل يوم";
  }

  // Sunday to Thursday reads as a range; a range across Saturday does not.
  const isRange =
    days.length >= 3 && days.every((day, index) => index === 0 || day === days[index - 1] + 1);

  if (isRange) {
    return `${dayLabels[days[0]]} إلى ${dayLabels[days[days.length - 1]]}`;
  }

  return days.map((day) => dayLabels[day]).join("، ");
}
