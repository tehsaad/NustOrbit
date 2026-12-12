import { addDaysYmd, dayBounds, formatInZone, ymdDayOfWeek, ymdInZone, zonedWallTime, type Ymd } from "./time";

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
  tasks: { title: string; dueAt: Date | null }[];
  overdue: number;
};

export function digestText(d: DigestInput, tz: string): { title: string; body: string } {
  const parts: string[] = [];
  if (d.exams.length) parts.push(`${d.exams.length} quiz/exam${d.exams.length === 1 ? "" : "s"} (${d.exams.slice(0, 2).map((e) => `${e.title} ${formatInZone(e.startsAt, tz, { weekday: "short" })}`).join(", ")})`);
  if (d.assignments.length) parts.push(`${d.assignments.length} assignment${d.assignments.length === 1 ? "" : "s"} due`);
  if (d.tasks.length) parts.push(`${d.tasks.length} task${d.tasks.length === 1 ? "" : "s"} planned`);
  if (d.overdue) parts.push(`${d.overdue} overdue`);
  const body = parts.length ? `This week: ${parts.join(", ")}.` : "Nothing pending on Orbit for the coming week.";
  return { title: "Your week ahead", body };
}

// ── Post-class reflection ─────────────────────────────

export const REFLECTION_DELAY_MS = 5 * 60_000;

export function reflectionFor(c: { title: string; endsAt: Date; course?: { id: string; code: string | null; name: string } | null }) {
  const name = c.course ? (c.course.code ?? c.course.name) : c.title;
  const q = c.course ? `?course=${encodeURIComponent(c.course.id)}` : "";
  return { at: new Date(c.endsAt.getTime() + REFLECTION_DELAY_MS), title: `What did you learn in ${name} today?`, body: "Two lines now save an hour before the quiz. Tap to write a quick note.", url: `/notes/new${q}` };
}

// ── Streaks ───────────────────────────────────────────

/**
 * Consecutive days (in the student's timezone) with at least one finished task
 * or completed focus session, ending today, or yesterday when nothing is done
 * yet today (the streak is still alive until the day ends).
 */
export function streak(doneAt: Date[], now: Date, tz: string): { current: number; best: number; today: boolean } {
  const key = (y: Ymd) => `${y.y}-${y.m}-${y.d}`;
  const days = new Set(doneAt.map((d) => key(ymdInZone(d, tz))));
  const todayYmd = ymdInZone(now, tz);
  const today = days.has(key(todayYmd));
  let current = 0;
  let day = today ? todayYmd : addDaysYmd(todayYmd, -1);
  while (days.has(key(day))) {
    current++;
    day = addDaysYmd(day, -1);
  }
  // Best run over the recorded days.
  const sorted = [...days].map((k) => k.split("-").map(Number)).map(([y, m, d]) => Date.UTC(y, m - 1, d)).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run = i > 0 && sorted[i] - sorted[i - 1] === 86400_000 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return { current, best: Math.max(best, current), today };
}

// ── Milestones ────────────────────────────────────────

export const MILESTONE_PRESETS: Record<number, string[]> = {
  2: ["First draft", "Final check and submit"],
  3: ["Understand the task and gather material", "Complete a full draft", "Review, polish and submit"],
  4: ["Understand the task and gather material", "Do the first half", "Finish the draft", "Review, polish and submit"],
};

/**
 * Splits the time until a deadline into `n` milestones, evenly, each due at
 * 21:00 local on its day. The last one is due 6 hours before the deadline so
 * there is room to submit. Returns [] when there isn't enough time for n steps.
 */
export function milestoneDates(now: Date, dueAt: Date, n: number, tz: string): Date[] {
  const end = new Date(dueAt.getTime() - 6 * 3600_000);
  const span = end.getTime() - now.getTime();
  if (n < 1 || span < n * 3600_000) return [];
  const out: Date[] = [];
  for (let i = 1; i <= n; i++) {
    const raw = new Date(now.getTime() + (span * i) / n);
    if (i === n) {
      out.push(end);
      continue;
    }
    const evening = zonedWallTime(ymdInZone(raw, tz), 21 * 60, tz);
    const { start } = dayBounds(raw, tz);
    out.push(evening > now && evening < end && evening >= start ? evening : raw);
  }
  // Keep them strictly increasing.
  for (let i = 1; i < out.length; i++) if (out[i] <= out[i - 1]) out[i] = new Date(out[i - 1].getTime() + 3600_000);
  return out;
}
