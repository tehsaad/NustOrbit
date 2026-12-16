import { addDaysYmd, formatInZone, ymdDayOfWeek, ymdInZone, zonedWallTime, type Ymd } from "./time";

/**
 * Alerts built only from dates Orbit actually has: a quiz or exam on the LMS
 * calendar (or one the student added), the week's pending work, and classes on
 * the timetable. Nothing here guesses that a quiz "might" happen.
 */

export const EXAM_ALERT_MS = 48 * 3600_000;

type ExamLike = { title: string; kind: string; startsAt: Date; createdAt: Date; course?: { code: string | null; name: string } | null };

const courseOf = (c?: { code: string | null; name: string } | null) => (c ? `${c.code ?? c.name}: ` : "");
const when = (d: Date, tz: string) => formatInZone(d, tz, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * The "quiz/exam in 2 days" alert. A quiz that reaches Orbit less than two days
 * ahead is announced as soon as it arrives instead of being skipped, since
 * nothing else would tell the student.
 */
export function examAlertFor(e: ExamLike, tz: string): { at: Date; title: string; body: string } | null {
  if (e.kind !== "QUIZ" && e.kind !== "EXAM") return null;
  const label = e.kind === "QUIZ" ? "Quiz" : "Exam";
  let at = new Date(e.startsAt.getTime() - EXAM_ALERT_MS);
  if (e.createdAt > at) at = e.createdAt;
  if (at >= e.startsAt) return null;
  const hours = Math.round((e.startsAt.getTime() - at.getTime()) / 3600_000);
  const lead = hours >= 36 ? "in 2 days" : hours >= 20 ? "tomorrow" : "soon";
  return { at, title: `${label} ${lead}: ${e.title}`, body: `${courseOf(e.course)}${when(e.startsAt, tz)}. Revise now so it isn't a rush.` };
}

/** Whole days from today to the exam's day, in the student's timezone (0 = today). */
export function daysUntil(at: Date, now: Date, tz: string): number {
  const a = ymdInZone(at, tz);
  const b = ymdInZone(now, tz);
  return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86400_000);
}

// ── Weekly digest ─────────────────────────────────────

export const DIGEST_DOW = 0; // Sunday
export const DIGEST_MINUTES = 19 * 60; // 19:00

/** Digest times (Sunday 19:00 local) strictly after `after`, up to `count`. */
export function nextDigestTimes(after: Date, tz: string, count = 1): Date[] {
  const out: Date[] = [];
  let day: Ymd = ymdInZone(after, tz);
  for (let i = 0; i < 7 * (count + 1) && out.length < count; i++, day = addDaysYmd(day, 1)) {
    if (ymdDayOfWeek(day) !== DIGEST_DOW) continue;
    const t = zonedWallTime(day, DIGEST_MINUTES, tz);
    if (t > after) out.push(t);
  }
  return out;
}

/** The most recent digest time at or before `now`. */
export function lastDigestTime(now: Date, tz: string): Date {
  let day: Ymd = ymdInZone(now, tz);
  for (let i = 0; i < 8; i++, day = addDaysYmd(day, -1)) {
    if (ymdDayOfWeek(day) !== DIGEST_DOW) continue;
    const t = zonedWallTime(day, DIGEST_MINUTES, tz);
    if (t <= now) return t;
  }
  return zonedWallTime(addDaysYmd(ymdInZone(now, tz), -7), DIGEST_MINUTES, tz);
}

export type DigestInput = {
  assignments: { title: string; dueAt: Date | null }[];
  exams: { title: string; kind: string; startsAt: Date }[];
  overdue: number;
};

export function digestText(d: DigestInput, tz: string): { title: string; body: string } {
  const parts: string[] = [];
  if (d.exams.length) parts.push(`${d.exams.length} quiz/exam${d.exams.length === 1 ? "" : "s"} (${d.exams.slice(0, 2).map((e) => `${e.title} ${formatInZone(e.startsAt, tz, { weekday: "short" })}`).join(", ")})`);
  if (d.assignments.length) parts.push(`${d.assignments.length} assignment${d.assignments.length === 1 ? "" : "s"} due`);
  if (d.overdue) parts.push(`${d.overdue} overdue`);
  const body = parts.length ? `This week: ${parts.join(", ")}.` : "Nothing pending on Orbit for the coming week.";
  return { title: "Your week ahead", body };
}
