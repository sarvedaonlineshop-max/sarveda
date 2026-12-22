import type { CourseScheduleRow } from "@/lib/content-meta";

export const COURSE_BATCH_EVENT = "sarveda-course-batch";
const STORAGE_KEY = "sarveda_course_batch";

export type CourseBatchChoice = {
  slug: string;
  label: string;
};

function prettyDate(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const value = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  const d = compact
    ? new Date(Number(compact[1]), Number(compact[2]) - 1, Number(compact[3]))
    : new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function courseBatchDates(row: CourseScheduleRow): string {
  const start = prettyDate(row.startDate);
  const end = prettyDate(row.endDate);
  if (start && end && start !== end) return `${start} – ${end}`;
  return start || end || "Dates to be announced";
}

function parseCourseDay(raw: string | null | undefined): Date | null {
  if (!raw?.trim()) return null;
  const value = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const parts = compact ?? iso;
  const d = parts
    ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function courseBatchOpen(row: CourseScheduleRow, now = new Date()): boolean {
  const end = parseCourseDay(row.endDate) || parseCourseDay(row.startDate);
  if (!end) return true;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return end >= today;
}

export function courseBatchLabel(row: CourseScheduleRow): string {
  return [courseBatchDates(row), row.location?.trim(), row.mode?.trim(), row.timings?.trim()]
    .filter(Boolean)
    .join(" · ");
}

export function saveCourseBatch(choice: CourseBatchChoice): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  window.dispatchEvent(new CustomEvent(COURSE_BATCH_EVENT, { detail: choice }));
}

export function readCourseBatch(slug?: string): CourseBatchChoice | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CourseBatchChoice;
    if (!parsed?.slug || !parsed?.label) return null;
    if (slug && parsed.slug !== slug) return null;
    return parsed;
  } catch {
    return null;
  }
}
