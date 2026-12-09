import "server-only";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { getOverview } from "@/server/queries/overview";
import { coursesWithStats } from "@/server/queries/courses";
import { classOccurrences } from "@/server/queries/schedule";
import { loadGpa } from "@/server/queries/gpa";
import { classComparison, computeStanding } from "@/domain/grades";
import { attendanceOutlook } from "@/domain/attendance";
import { isConfirmedSubmitted, matchesFilter } from "@/domain/deadlines";
import { dayBounds, weekBounds } from "@/domain/time";
import { NOTIFY_KINDS } from "@/domain/activity";
import { pct } from "@/lib/format";

/**
 * The connector's read-only answers, as short plain text. Each function takes
 * the user id from the verified access token (never from tool arguments) and
 * only reads. Results are cut to about 1,500 tokens by default; `full` allows
 * about four times that.
 */

export const DEFAULT_CHARS = 6000;
export const FULL_CHARS = 24000;

export type Detail = "summary" | "full";
const budget = (detail?: Detail) => (detail === "full" ? FULL_CHARS : DEFAULT_CHARS);

/** Joins lines, stopping before the character budget and saying how many were left out. */
export function fit(lines: string[], maxChars: number, hint = "Ask for fewer items or a narrower filter."): string {
  const out: string[] = [];
  let used = 0;
  for (let i = 0; i < lines.length; i++) {
    const cost = lines[i].length + 1;
    if (used + cost > maxChars - 120) {
      out.push(`…and ${lines.length - i} more line${lines.length - i === 1 ? "" : "s"} not shown. ${hint}`);
      break;
    }
    out.push(lines[i]);
    used += cost;
  }
  return out.join("\n");
}

export const CONSENT_MESSAGE =
  "Orbit isn't storing this student's academic records yet, so there is nothing to read. Ask them to open Orbit and choose Allow on the storage prompt (or Settings → Your data), then try again.";

/** Null when the student has allowed Orbit to keep their records; otherwise the message every tool returns instead of data. */
export async function consentBlock(userId: string): Promise<string | null> {
  const p = await db.userPreference.findUnique({ where: { userId }, select: { dataConsentAt: true } });
  return p?.dataConsentAt ? null : CONSENT_MESSAGE;
}

const fmt = (d: Date, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...o }).format(d);
const hm = (d: Date, tz: string) => fmt(d, tz, { hour: "2-digit", minute: "2-digit", hour12: false });
const when = (d: Date, tz: string) => fmt(d, tz, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const short = (c: { code: string | null; name: string } | null | undefined) => (c ? (c.code ?? c.name) : "no course");
const UNI: Record<string, string> = { UNKNOWN: "status unknown", NOT_SUBMITTED: "not submitted", SUBMITTED: "submitted", GRADED: "graded" };

function courseFilter(course?: string) {
  const q = course?.trim();
  return q ? { OR: [{ code: { equals: q, mode: "insensitive" as const } }, { name: { contains: q, mode: "insensitive" as const } }] } : {};
}

// 1. get_overview
export async function overviewText(userId: string, now = new Date()): Promise<string> {
  const o = await getOverview(userId, now);
  const tz = o.tz;
  const [due7, unseen] = await Promise.all([
    db.assignment.count({ where: { userId, universityStatus: { notIn: ["SUBMITTED", "GRADED"] }, dueAt: { gte: now, lte: new Date(now.getTime() + 7 * 86400_000) } } }),
    db.activityEvent.count({ where: { userId, seenAt: null, kind: { in: [...NOTIFY_KINDS] } } }),
  ]);
  const next = o.assignments[0];
  const lines = [
    `Now: ${fmt(now, tz, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })} (${tz})`,
    next?.dueAt ? `Next deadline: ${next.title} (${short(next.course)}), due ${when(next.dueAt, tz)}, ${UNI[next.universityStatus]}.` : "Next deadline: nothing unsubmitted is due in the next 7 days.",
    o.classesToday.length ? "Classes today:" : "Classes today: none.",
    ...o.classesToday.map((c) => `- ${hm(c.startsAt, tz)}–${hm(c.endsAt, tz)} ${c.title}${c.room ? `, ${c.room}` : ""}${c.status !== "SCHEDULED" ? ` (${c.status.toLowerCase()})` : ""}`),
    `Due in the next 7 days: ${due7}. Overdue: ${o.overdueCount}. Unseen updates (new marks or assignments): ${unseen}.`,
  ];
  return fit(lines, DEFAULT_CHARS);
}

// 2. list_assignments
export type AssignmentListFilter = "pending" | "overdue" | "submitted" | "all";

export async function assignmentsText(userId: string, args: { filter?: AssignmentListFilter; limit?: number; detail?: Detail }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const filter = args.filter ?? "pending";
  const limit = Math.min(Math.max(args.limit ?? 10, 1), 50);
  const all = await db.assignment.findMany({ where: { userId }, include: { course: { select: { code: true, name: true } } }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }] });
  const list = all.filter((a) => (filter === "submitted" ? isConfirmedSubmitted(a) : matchesFilter(a, filter, now, tz)));
  if (list.length === 0) return `No ${filter === "all" ? "" : `${filter} `}assignments.`;
  const shown = list.slice(0, limit);
  const lines = [
    `${list.length} ${filter} assignment${list.length === 1 ? "" : "s"}${list.length > shown.length ? `, showing ${shown.length}` : ""} (times in ${tz}):`,
    ...shown.map((a) => {
      const bits = [a.dueAt ? `due ${when(a.dueAt, tz)}` : "no due date", `LMS: ${UNI[a.universityStatus]}`];
      if (!isConfirmedSubmitted(a) && a.dueAt && a.dueAt < now) bits.push("overdue");
      if (a.obtainedMarks != null) bits.push(`marks ${a.obtainedMarks}${a.maxMarks ? `/${a.maxMarks}` : ""}`);
      if (args.detail === "full" && a.weightPct != null) bits.push(`${a.weightPct}% of course`);
      return `- ${a.title} (${short(a.course)}): ${bits.join("; ")}`;
    }),
  ];
  return fit(lines, budget(args.detail));
}

// 3. get_marks
export async function marksText(userId: string, args: { course?: string; detail?: Detail }): Promise<string> {
  const courses = await db.course.findMany({
    where: { userId, archived: false, ...courseFilter(args.course) },
    include: { assessments: { orderBy: [{ heldAt: "asc" }, { createdAt: "asc" }] } },
    orderBy: [{ code: "asc" }, { name: "asc" }],
  });
  if (courses.length === 0) return args.course ? `No course matches "${args.course}".` : "No courses yet.";
  const lines: string[] = [];
  for (const c of courses) {
    const s = computeStanding(c.assessments);
    const vs = classComparison(c.assessments);
    const you = s.gradedCount ? `you ${pct(s.weightedPctSoFar ?? s.rawPct)} ${s.weightedPctSoFar != null ? "weighted" : "raw"} on ${s.gradedWeight}% of the course graded` : "no marks yet";
    const cls = vs ? `class average ${pct(vs.classPct)} vs your ${pct(vs.youPct)} on the same ${vs.count} assessment${vs.count === 1 ? "" : "s"}` : "class average not published";
    lines.push(`${c.code ? `${c.code} ` : ""}${c.name}: ${you}; ${cls}.`);
    if (args.detail === "full") {
      for (const a of c.assessments) {
        const got = a.obtainedMarks != null ? `${a.obtainedMarks}/${a.maxMarks} (${pct((a.obtainedMarks / a.maxMarks) * 100)})` : `pending/${a.maxMarks}`;
        lines.push(`  - ${a.title}: ${got}${a.weightPct != null ? `, weight ${a.weightPct}%` : ""}${a.classAverage != null ? `, class avg ${a.classAverage}` : ""}`);
      }
    }
  }
  return fit(lines, budget(args.detail), 'Pass a course code, or detail: "full" for one course at a time.');
}

// 4. get_attendance
export async function attendanceText(userId: string, args: { course?: string }): Promise<string> {
  const q = args.course?.trim().toLowerCase();
  const courses = (await coursesWithStats(userId)).filter((c) => !q || c.code?.toLowerCase() === q || c.name.toLowerCase().includes(q));
  if (courses.length === 0) return args.course ? `No course matches "${args.course}".` : "No courses yet.";
  const lines = courses.map((c) => {
    const s = c.attendanceSummary;
    if (s.total === 0) return `${short(c)}: no attendance recorded yet.`;
    const o = attendanceOutlook(s, c.threshold);
    const outlook =
      o.kind === "safe" ? `can miss ${o.canMiss} more` : o.kind === "at-risk" ? `below the minimum: must attend the next ${o.mustAttend}` : o.kind === "no-threshold" ? "no minimum set in Orbit" : "message" in o ? o.message : "";
    return `${short(c)}: ${pct(s.pct)} (${s.attended}/${s.total} attended)${c.threshold != null ? `, minimum ${c.threshold}%` : ""}; ${outlook}.`;
  });
  return fit(lines, DEFAULT_CHARS);
}

// 5. get_timetable
export type TimetableDay = "today" | "tomorrow" | "week";

export async function timetableText(userId: string, args: { day?: TimetableDay }, now = new Date()): Promise<string> {
  const prefs = await getPrefs(userId);
  const tz = prefs.timezone;
  const day = args.day ?? "today";
  const range = day === "week" ? weekBounds(now, tz, prefs.weekStartsOn) : dayBounds(day === "tomorrow" ? new Date(now.getTime() + 86400_000) : now, tz);
  const classes = await classOccurrences(userId, range.start, range.end);
  if (classes.length === 0) return `No classes ${day === "week" ? "this week" : day}.`;
  const lines: string[] = [];
  let lastDay = "";
  for (const c of classes) {
    const d = fmt(c.startsAt, tz, { weekday: "short", day: "numeric", month: "short" });
    if (d !== lastDay) {
      lines.push(d);
      lastDay = d;
    }
    lines.push(`- ${hm(c.startsAt, tz)}–${hm(c.endsAt, tz)} ${c.title}${c.room ? `, ${c.room}` : ""}${c.status !== "SCHEDULED" ? ` (${c.status.toLowerCase()})` : ""}`);
  }
  return fit(lines, DEFAULT_CHARS);
}

// 6. whats_new
export async function whatsNewText(userId: string, args: { limit?: number }): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const limit = Math.min(Math.max(args.limit ?? 10, 1), 50);
  const events = await db.activityEvent.findMany({ where: { userId, kind: { in: [...NOTIFY_KINDS] } }, orderBy: { createdAt: "desc" }, take: limit });
  if (events.length === 0) return "No new marks, grades or assignments yet.";
  const lines = events.map((e) => `- ${when(e.createdAt, tz)}${e.seenAt ? "" : " (unseen)"}: ${e.title}${e.detail ? `. ${e.detail}` : ""}`);
  return fit([`Latest ${events.length} update${events.length === 1 ? "" : "s"}, newest first:`, ...lines], DEFAULT_CHARS);
}

// 7. get_gpa
export async function gpaText(userId: string, args: { detail?: Detail }): Promise<string> {
  const { grades, summary } = await loadGpa(userId);
  if (grades.length === 0) return "No official grades yet. GPA appears once results are published on Qalam.";
  const byId = new Map(grades.map((g) => [g.id, g]));
  const lines: string[] = [];
  for (const t of summary.terms) {
    lines.push(`${t.term}: SGPA ${t.sgpa != null ? t.sgpa.toFixed(2) : "not available (missing grade points or credit hours)"}${t.credits ? ` over ${t.credits} credit hours` : ""}.`);
    if (args.detail === "full") {
      for (const r of t.rows) {
        const g = byId.get(r.id);
        lines.push(`  - ${short(g?.course)}: ${g?.letter ?? "no letter"}${r.points != null ? ` (${r.points.toFixed(2)} points)` : ""}${!r.inCgpa ? ", repeated, not in CGPA" : ""}`);
      }
    }
  }
  lines.push(`CGPA: ${summary.cgpa != null ? summary.cgpa.toFixed(2) : "not available"}${summary.cgpaCredits ? ` over ${summary.cgpaCredits} credit hours` : ""}.`);
  lines.push(...summary.notes);
  lines.push("This is worked out from the grades Orbit has; the official CGPA is the one on the transcript.");
  return fit(lines, budget(args.detail));
}
