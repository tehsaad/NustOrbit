import "server-only";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { getOverview } from "@/server/queries/overview";
import { coursesWithStats } from "@/server/queries/courses";
import { classOccurrences } from "@/server/queries/schedule";
import { loadGpa } from "@/server/queries/gpa";
import { categoryBreakdown, classComparison, computeStanding, standingFromCategories } from "@/domain/grades";
import { attendanceOutlook } from "@/domain/attendance";
import { isConfirmedSubmitted, isOverdue, matchesFilter , overdueWhere } from "@/domain/deadlines";
import { dayBounds, weekBounds, zonedWallTime } from "@/domain/time";
import { daysUntil } from "@/domain/alerts";
import { progressFor } from "@/server/queries/productivity";
import { NOTIFY_KINDS, type ActivityKind } from "@/domain/activity";
import { pct } from "@/lib/format";
import { upcomingClassPosts } from "@/server/class-hub";
import { KIND_LABEL, courseText, postWhen, type PostKind } from "@/domain/class-hub";
import { freshness } from "@/domain/freshness";
import { bellFor } from "@/server/queries/notifications";
import { extensionOnly } from "@/server/integrations/providers/lms";

/**
 * The connector's answers, as short plain text. Each function takes the user
 * id from the verified access token (never from tool arguments). All of them
 * read, except add_task, complete_task and add_reminder, which only touch the
 * student's own Orbit tasks and reminders (scope orbit:plan). Results are cut to about 1,500 tokens by default; `full` allows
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
const UNI: Record<string, string> = { UNKNOWN: "LMS status not checked yet", NOT_SUBMITTED: "not submitted", SUBMITTED: "submitted", GRADED: "graded" };

/**
 * Where a deadline stands, as the Assignments page shows it. An LMS item whose
 * status Orbit hasn't read yet is never called overdue: its due date has passed,
 * that's all Orbit knows.
 */
function dueState(a: Parameters<typeof isOverdue>[0] & { opensAt?: Date | null }, now: Date): "not open yet" | "overdue" | "due date passed" | null {
  if (isConfirmedSubmitted(a)) return null;
  if (a.opensAt && a.opensAt > now) return "not open yet";
  if (isOverdue(a, now)) return "overdue";
  if (a.dueAt && a.dueAt < now) return "due date passed";
  return null;
}

const SOURCE_NAME: Record<string, string> = { qalam: "Qalam", lms: "LMS" };

/** One line per Qalam/LMS connection: when it last synced successfully and whether it is healthy. */
async function syncLines(userId: string, now: Date, tz: string): Promise<string[]> {
  const conns = await db.integrationConnection.findMany({ where: { userId, provider: { in: ["qalam", "lms"] }, status: { not: "DISCONNECTED" } }, orderBy: { provider: "desc" } });
  return conns.map((c) => {
    const f = freshness(c.lastSuccessAt, now);
    const problem = c.status === "NEEDS_REAUTH" ? "needs reconnecting in Orbit's Integrations" : c.status === "ERROR" ? "the last sync failed" : c.status === "PAUSED" ? "syncing is paused" : null;
    const at = c.lastSuccessAt ? ` (${when(c.lastSuccessAt, tz)})` : "";
    return `${SOURCE_NAME[c.provider] ?? c.provider}: ${f.label.replace(/^Synced/, "synced").replace(/^Never synced/, "never synced")}${at}${problem ? `; ${problem}` : ""}${extensionOnly(c) ? "; via the Orbit browser extension" : ""}.`;
  });
}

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
  const sync = await syncLines(userId, now, tz);
  if (sync.length) lines.push(`Last synced: ${sync.join(" ")}`);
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
    `${list.length} ${filter} assignment${list.length === 1 ? "" : "s"}${list.length > shown.length ? `, showing ${shown.length}` : ""} (times in ${tz}; LMS items are only the student's own section's):`,
    ...shown.map((a) => {
      const bits = [
        ...(a.opensAt ? [`opens ${when(a.opensAt, tz)}`] : []),
        a.dueAt ? `due ${when(a.dueAt, tz)}` : "no due date",
        a.source === "LMS" ? `LMS: ${UNI[a.universityStatus]}` : `status: ${a.universityStatus === "UNKNOWN" ? "not from a university source" : UNI[a.universityStatus]}`,
      ];
      const state = dueState(a, now);
      if (state) bits.push(state);
      if (a.section) bits.push(`for section ${a.section.replace(/,/g, ", ")}`);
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
    const cats = categoryBreakdown(c.assessments);
    // Qalam items rarely carry weights of their own; its category weights do (as the marks card shows).
    const w = standingFromCategories(s, cats);
    const byCategory = w !== s && cats != null;
    const graded = byCategory ? cats.rows.some((r) => r.graded > 0) : s.gradedCount > 0;
    const you = !graded
      ? "no marks yet"
      : byCategory
        ? `you ${pct(w.weightedPctSoFar)} weighted by Qalam's category weights on the ${w.gradedWeight}% of the course graded (${w.earnedPoints} of ${w.gradedWeight} points)`
        : `you ${pct(s.weightedPctSoFar ?? s.rawPct)} ${s.weightedPctSoFar != null ? "weighted" : "raw"} on ${s.gradedWeight}% of the course graded`;
    const cls = byCategory
      ? cats.classEstimatedPct != null
        ? `class average ${pct(cats.classEstimatedPct)} on the same graded share${cats.classPoints != null ? ` (${cats.classPoints} points)` : ""}`
        : "class average not published for every graded category"
      : vs
        ? `class average ${pct(vs.classPct)} vs your ${pct(vs.youPct)} on the same ${vs.count} assessment${vs.count === 1 ? "" : "s"}`
        : "class average not published";
    const left = graded && w.remainingWeight > 0 ? `; ${w.remainingWeight}% still to be graded${w.maxAttainablePct != null ? `, at most ${w.maxAttainablePct}% possible` : ""}` : "";
    lines.push(`${c.code ? `${c.code} ` : ""}${c.name}: ${you}; ${cls}${left}.`);
    if (cats) lines.push(`  Qalam weights: ${cats.rows.map((r) => `${r.name} ${r.weightPct != null ? `${r.weightPct}%` : "?"}${r.classPct != null ? ` (you ${pct(r.youPct)}, class ${pct(r.classPct)})` : r.youPct != null ? ` (you ${pct(r.youPct)})` : ""}`).join("; ")}`);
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
    lines.push(`- ${hm(c.startsAt, tz)}–${hm(c.endsAt, tz)} ${c.title}${c.room ? `, ${c.room}` : ""}${c.status !== "SCHEDULED" ? ` (${c.status.toLowerCase()})` : c.extra ? " (extra/make-up)" : ""}`);
  }
  return fit(lines, DEFAULT_CHARS);
}

// 6. whats_new
export type UpdateKind = "marks" | "assignments" | "material" | "notices" | "classes" | "fees" | "posts";
const UPDATE_KINDS: Record<UpdateKind, ActivityKind[]> = {
  marks: ["NEW_MARK", "MARK_CHANGED", "GRADE_POSTED"],
  assignments: ["NEW_ASSIGNMENT"],
  material: ["NEW_MATERIAL"],
  notices: ["NEW_NOTICE"],
  classes: ["CLASS_CHANGED"],
  fees: ["INVOICE_POSTED"],
  posts: ["CLASS_POST"],
};

export async function whatsNewText(userId: string, args: { limit?: number; kind?: UpdateKind }): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const limit = Math.min(Math.max(args.limit ?? 10, 1), 50);
  const kinds = args.kind ? UPDATE_KINDS[args.kind] : [...NOTIFY_KINDS];
  const events = await db.activityEvent.findMany({ where: { userId, kind: { in: kinds } }, orderBy: { createdAt: "desc" }, take: limit });
  if (events.length === 0) return args.kind ? `No ${args.kind} updates yet.` : "No new marks, grades, assignments, material or notices yet.";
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

// 8. get_alerts — what the student should hear about now (for Claude Duet and scheduled tasks)
export async function alertsText(userId: string, args: { hours?: number }, now = new Date()): Promise<string> {
  const prefs = await getPrefs(userId);
  const tz = prefs.timezone;
  const hours = Math.min(Math.max(args.hours ?? 48, 1), 168);
  const until = new Date(now.getTime() + hours * 3600_000);
  const today = dayBounds(now, tz);
  const [exams, due, overdue, reminders, tasks, overdueTasks, unseen, progress, classChanges, unpaid, crNotices, opening] = await Promise.all([
    db.calendarEvent.findMany({ where: { userId, kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gte: now, lte: until } }, include: { course: { select: { code: true, name: true } } }, orderBy: { startsAt: "asc" }, take: 20 }),
    db.assignment.findMany({ where: { userId, universityStatus: { notIn: ["SUBMITTED", "GRADED"] }, dueAt: { gte: now, lte: until } }, include: { course: { select: { code: true, name: true } } }, orderBy: { dueAt: "asc" }, take: 20 }),
    db.assignment.count({ where: { userId, dueAt: { lt: now }, ...overdueWhere } }),
    db.reminder.findMany({ where: { userId, status: "ACTIVE", remindAt: { lte: until } }, orderBy: { remindAt: "asc" }, take: 20 }),
    db.task.findMany({ where: { userId, status: { not: "DONE" }, dueAt: { gte: now, lte: until } }, include: { course: { select: { code: true, name: true } } }, orderBy: { dueAt: "asc" }, take: 20 }),
    db.task.count({ where: { userId, status: { not: "DONE" }, dueAt: { lt: now } } }),
    db.activityEvent.count({ where: { userId, seenAt: null, kind: { in: [...NOTIFY_KINDS] } } }),
    progressFor(userId, tz, now),
    db.classSession.findMany({ where: { userId, source: { in: ["QALAM", "CLASS_HUB"] }, startsAt: { gte: now, lte: until } }, include: { course: { select: { code: true, name: true } } }, orderBy: { startsAt: "asc" }, take: 20 }),
    db.invoice.findMany({ where: { userId, state: "UNPAID", OR: [{ dueDate: null }, { dueDate: { lte: until } }] }, orderBy: { dueDate: "asc" }, take: 10 }),
    db.classPost.findMany({ where: { kind: "NOTICE", hiddenAt: null, createdAt: { gte: new Date(now.getTime() - 48 * 3600_000) }, hub: { members: { some: { userId } } } }, include: { hub: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.assignment.findMany({ where: { userId, universityStatus: { notIn: ["SUBMITTED", "GRADED"] }, opensAt: { gt: now, lte: until } }, include: { course: { select: { code: true, name: true } } }, orderBy: { opensAt: "asc" }, take: 10 }),
  ]);
  const lines = [`Alerts for the next ${hours} hours (now ${when(now, tz)}, ${tz}). Only dates Orbit actually has; nothing is predicted.`];
  for (const e of exams) lines.push(`- ${e.kind === "QUIZ" ? "Quiz" : "Exam"}: ${e.title} (${short(e.course)}) ${when(e.startsAt, tz)}, ${daysLabel(daysUntil(e.startsAt, now, tz))}.`);
  for (const c of classChanges)
    lines.push(`- ${c.status === "CANCELLED" ? "Cancelled class" : "Make-up/rescheduled class"}: ${c.title ?? short(c.course)} (${short(c.course)}) ${when(c.startsAt, tz)}${c.room ? `, ${c.room}` : ""}, ${c.source === "CLASS_HUB" ? "as the class representative posted" : "as a Qalam notice said"}.`);
  for (const n of crNotices) lines.push(`- Class representative notice in ${n.hub.name}: ${n.title}${n.body ? `. ${n.body.slice(0, 200)}` : ""} (posted ${when(n.createdAt, tz)}).`);
  for (const i of unpaid) lines.push(`- Unpaid ${i.category === "MESS" ? "mess" : "fee"} invoice ${i.challanId}${i.amount != null ? ` (Rs ${i.amount.toLocaleString("en-PK")})` : ""}${i.dueDate ? `, due ${fmt(i.dueDate, tz, { weekday: "short", day: "numeric", month: "short" })}${i.dueDate < now ? " (past due)" : ""}` : ""}.`);
  for (const a of due) lines.push(`- Deadline: ${a.title} (${short(a.course)}) due ${when(a.dueAt!, tz)}, ${a.universityStatus === "UNKNOWN" && a.source === "LMS" ? "LMS status not checked yet" : "not submitted yet"}${a.opensAt && a.opensAt > now ? ` (submissions open ${when(a.opensAt, tz)})` : ""}.`);
  for (const a of opening) if (!due.some((d) => d.id === a.id)) lines.push(`- Submission opens: ${a.title} (${short(a.course)}) opens ${when(a.opensAt!, tz)}${a.dueAt ? `, due ${when(a.dueAt, tz)}` : ""}.`);
  for (const r of reminders) lines.push(`- Reminder${r.remindAt < now ? " (due now)" : ""}: ${r.title}${r.body ? `. ${r.body}` : ""}, ${when(r.remindAt < now ? now : r.remindAt, tz)}.`);
  for (const t of tasks) lines.push(`- Task: ${t.title}${t.course ? ` (${short(t.course)})` : ""} due ${when(t.dueAt!, tz)}.`);
  if (overdue) lines.push(`- ${overdue} assignment${overdue === 1 ? " is" : "s are"} overdue and not submitted.`);
  if (overdueTasks) lines.push(`- ${overdueTasks} task${overdueTasks === 1 ? " is" : "s are"} past due.`);
  if (unseen) lines.push(`- ${unseen} new update${unseen === 1 ? "" : "s"} (marks, assignments, new LMS material, Qalam notices, class changes or class representative posts) the student hasn't seen (ask whats_new).`);
  const s = progress.streak;
  if (s.current && !s.today && now >= new Date(today.start.getTime() + 18 * 3600_000)) lines.push(`- Study streak of ${s.current} day${s.current === 1 ? "" : "s"} ends at midnight unless they finish a task or focus session today.`);
  if (lines.length === 1) lines.push("Nothing needs the student's attention in this window. Don't send a message.");
  return fit(lines, DEFAULT_CHARS);
}

const daysLabel = (d: number) => (d <= 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`);

// 9. get_exams — days until each quiz and exam on the calendar
export async function examsText(userId: string, args: { days?: number }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const days = Math.min(Math.max(args.days ?? 60, 1), 180);
  const list = await db.calendarEvent.findMany({ where: { userId, kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gte: now, lte: new Date(now.getTime() + days * 86400_000) } }, include: { course: { select: { code: true, name: true } } }, orderBy: { startsAt: "asc" }, take: 40 });
  if (list.length === 0) return `No quizzes or exams on the student's calendar in the next ${days} days. Orbit only knows dates the LMS calendar, Qalam (assessment list and datesheet) or the student added; it doesn't guess.`;
  return fit([`${list.length} quiz/exam date${list.length === 1 ? "" : "s"} in the next ${days} days:`, ...list.map((e) => `- ${daysLabel(daysUntil(e.startsAt, now, tz))}: ${e.title} (${short(e.course)}), ${e.allDay ? `${fmt(e.startsAt, tz, { weekday: "short", day: "numeric", month: "short" })}, time not given` : when(e.startsAt, tz)}${e.location ? `, ${e.location}` : ""}`)], DEFAULT_CHARS);
}

// 10. list_tasks
export async function tasksText(userId: string, args: { limit?: number }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const limit = Math.min(Math.max(args.limit ?? 15, 1), 50);
  const [tasks, progress] = await Promise.all([
    db.task.findMany({ where: { userId, status: { not: "DONE" } }, include: { course: { select: { code: true, name: true } }, assignment: { select: { title: true } } }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { priority: "asc" }], take: limit }),
    progressFor(userId, tz, now),
  ]);
  const s = progress.streak;
  const lines = [
    `Streak: ${s.current} day${s.current === 1 ? "" : "s"}${s.today ? " (today done)" : ""}, best ${s.best}. Today: ${progress.doneToday}/${progress.dueToday} tasks done, ${progress.focusToday} focused minutes.`,
    tasks.length ? `Open tasks (${tasks.length}${tasks.length === limit ? "+" : ""}), soonest first:` : "No open tasks.",
    ...tasks.map((t) => `- ${t.title}${t.course ? ` (${short(t.course)})` : ""}: ${t.dueAt ? `due ${when(t.dueAt, tz)}${t.dueAt < now ? ", overdue" : ""}` : "no date"}${t.priority === 1 ? ", high priority" : ""}`),
  ];
  return fit(lines, DEFAULT_CHARS);
}

// 11–13. Planning (scope orbit:plan): add_task, complete_task, add_reminder

/** "2026-12-14 18:00", "2026-12-14T18:00" (student's local time) or a full ISO time with offset. */
export function parseLocalTime(input: string, tz: string): Date | null {
  const v = input.trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(v)) {
    const t = new Date(v);
    return Number.isNaN(t.getTime()) ? null : t;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(v);
  if (!m) return null;
  const ymd = { y: +m[1], m: +m[2], d: +m[3] };
  const minutes = m[4] != null ? +m[4] * 60 + +m[5] : 9 * 60;
  if (ymd.m < 1 || ymd.m > 12 || ymd.d < 1 || ymd.d > 31 || minutes >= 24 * 60) return null;
  return zonedWallTime(ymd, minutes, tz);
}

export async function addTask(userId: string, args: { title: string; due?: string; course?: string; priority?: "high" | "normal" | "low"; notes?: string }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const dueAt = args.due ? parseLocalTime(args.due, tz) : null;
  if (args.due && !dueAt) return `Couldn't read the due time "${args.due}". Use "YYYY-MM-DD HH:mm" in ${tz}.`;
  const course = args.course ? await db.course.findFirst({ where: { userId, archived: false, ...courseFilter(args.course) }, select: { id: true, code: true, name: true } }) : null;
  if (args.course && !course) return `No course matches "${args.course}". The task wasn't added.`;
  const t = await db.task.create({
    data: { userId, title: args.title.trim().slice(0, 200), notes: args.notes?.slice(0, 2000) ?? null, dueAt, courseId: course?.id ?? null, kind: "STUDY", priority: args.priority === "high" ? 1 : args.priority === "low" ? 3 : 2 },
  });
  return `Added to Orbit tasks: ${t.title}${course ? ` (${short(course)})` : ""}${dueAt ? `, due ${when(dueAt, tz)}${dueAt < now ? " (already past)" : ""}` : ""}.`;
}

export async function completeTask(userId: string, args: { title: string }): Promise<string> {
  const q = args.title.trim();
  const matches = await db.task.findMany({ where: { userId, status: { not: "DONE" }, title: { contains: q, mode: "insensitive" } }, select: { id: true, title: true }, take: 6 });
  const exact = matches.filter((m) => m.title.toLowerCase() === q.toLowerCase());
  const pick = exact.length === 1 ? exact : matches;
  if (pick.length === 0) return `No open task matches "${q}".`;
  if (pick.length > 1) return `More than one open task matches "${q}": ${pick.map((m) => `"${m.title}"`).join(", ")}. Ask which one, then call again with its exact title.`;
  await db.task.update({ where: { id: pick[0].id }, data: { status: "DONE", completedAt: new Date() } });
  return `Marked done: ${pick[0].title}. It counts towards today's streak.`;
}

export async function addReminder(userId: string, args: { title: string; at: string; repeat?: "none" | "daily" | "weekdays" | "weekly"; note?: string }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const at = parseLocalTime(args.at, tz);
  if (!at) return `Couldn't read the time "${args.at}". Use "YYYY-MM-DD HH:mm" in ${tz}.`;
  const recurrence = (args.repeat ?? "none").toUpperCase() as "NONE" | "DAILY" | "WEEKDAYS" | "WEEKLY";
  if (recurrence === "NONE" && at <= now) return "That time has already passed. Pick a future time.";
  await db.reminder.create({ data: { userId, title: args.title.trim().slice(0, 200), body: args.note?.slice(0, 1000) ?? null, remindAt: at, recurrence, timezone: tz, channels: ["PUSH", "IN_APP"] } });
  return `Reminder set in Orbit for ${when(at, tz)}${recurrence !== "NONE" ? `, repeating ${recurrence.toLowerCase()}` : ""}: ${args.title.trim()}. It arrives as an Orbit notification on devices where notifications are on, and shows in get_alerts.`;
}

// 14. get_course_info — official weightages, outline and Qalam quiz/exam dates
type OutlineJson = { component: string; books?: { kind: string; title: string; authors: string | null; edition: string | null; year: string | null }[]; clos?: { code: string; description: string | null }[]; weeks?: { week: string; contents: string | null }[] }[];

export async function courseInfoText(userId: string, args: { course?: string; detail?: Detail }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const courses = await db.course.findMany({
    where: { userId, archived: false, ...courseFilter(args.course) },
    include: {
      weightages: { orderBy: [{ component: "asc" }, { weightPct: "desc" }] },
      events: { where: { source: "QALAM", kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gte: now } }, orderBy: { startsAt: "asc" }, take: 6 },
    },
    orderBy: [{ code: "asc" }, { name: "asc" }],
  });
  if (courses.length === 0) return args.course ? `No course matches "${args.course}".` : "No courses yet.";
  const lines: string[] = [];
  for (const c of courses) {
    lines.push(`${c.code ? `${c.code} ` : ""}${c.name}${c.creditHours != null ? `, ${c.creditHours} credit hours` : ""}${c.instructor ? `, ${c.instructor}` : ""}`);
    const byComp = new Map<string, typeof c.weightages>();
    for (const w of c.weightages) byComp.set(w.component, [...(byComp.get(w.component) ?? []), w]);
    if (byComp.size === 0) lines.push("  Official weightages: not synced from Qalam yet.");
    for (const [comp, ws] of byComp) {
      lines.push(
        `  ${comp} weightages (Qalam): ${ws
          .map((w) => `${w.type} ${w.weightPct != null ? `${w.weightPct}%` : "?"}${w.rangeMinPct != null && w.rangeMaxPct != null ? ` (allowed ${w.rangeMinPct}–${w.rangeMaxPct}%)` : ""}${w.considerTop ? `, best ${w.considerTop} count` : ""}`)
          .join("; ")}`,
      );
    }
    for (const e of c.events) lines.push(`  - ${e.kind === "QUIZ" ? "Quiz" : "Exam"} on Qalam: ${e.title}, ${e.allDay ? fmt(e.startsAt, tz, { weekday: "short", day: "numeric", month: "short" }) : when(e.startsAt, tz)}`);
    if (args.detail === "full" && c.outline) {
      for (const o of c.outline as OutlineJson) {
        const books = (o.books ?? []).map((b) => `${b.title}${b.authors ? ` by ${b.authors}` : ""}${b.edition ? `, ${b.edition} ed.` : ""}${b.kind === "REFERENCE" ? " (reference)" : ""}`);
        if (books.length) lines.push(`  ${o.component} books: ${books.join("; ")}`);
        if (o.clos?.length) lines.push(`  ${o.component} learning outcomes: ${o.clos.map((x) => `${x.code}${x.description ? ` ${x.description}` : ""}`).join("; ")}`);
        if (o.weeks?.length) lines.push(`  ${o.component} weekly plan: ${o.weeks.map((w) => `wk ${w.week}: ${w.contents ?? "-"}`).join("; ")}`);
      }
    }
  }
  return fit(lines, budget(args.detail), 'Pass a course code, or detail: "full" for one course at a time.');
}

// 15. get_notices — Qalam notifications and course announcements
export async function noticesText(userId: string, args: { course?: string; limit?: number }): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const limit = Math.min(Math.max(args.limit ?? 10, 1), 50);
  const list = await db.notice.findMany({
    where: { userId, ...(args.course ? { course: courseFilter(args.course) } : {}) },
    include: { course: { select: { code: true, name: true } } },
    orderBy: [{ postedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: limit,
  });
  if (list.length === 0) return args.course ? `No Qalam announcements for "${args.course}".` : "No Qalam notifications or course announcements.";
  return fit(
    list.map((n) => `- ${n.postedAt ? when(n.postedAt, tz) : "undated"} ${n.kind === "COURSE_ANNOUNCEMENT" ? `[${short(n.course)}]` : "[Qalam]"} ${n.title}${n.body ? `: ${n.body}` : ""}`),
    DEFAULT_CHARS,
  );
}

// 16. get_fees — Qalam fee and mess invoices
export async function feesText(userId: string): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const list = await db.invoice.findMany({ where: { userId }, orderBy: [{ dueDate: { sort: "desc", nulls: "last" } }], take: 30 });
  if (list.length === 0) return "No fee or mess invoices on Qalam.";
  const day = (d: Date | null) => (d ? fmt(d, tz, { day: "numeric", month: "short", year: "numeric" }) : "-");
  const unpaid = list.filter((i) => i.state === "UNPAID");
  return fit(
    [
      unpaid.length ? `${unpaid.length} unpaid invoice${unpaid.length === 1 ? "" : "s"}.` : "No unpaid invoices.",
      ...list.map(
        (i) =>
          `- ${i.category === "MESS" ? "Mess" : "Fee"} ${i.challanId}${i.type ? ` (${i.type})` : ""}${i.term ? `, ${i.term}` : ""}: ${i.amount != null ? `Rs ${i.amount.toLocaleString("en-PK")}` : "amount not shown"}, due ${day(i.dueDate)}, ${i.statusText ?? i.state.toLowerCase()}${i.paidDate ? `, paid ${day(i.paidDate)}` : ""}${i.scholarshipPct ? `, scholarship ${i.scholarshipPct}%` : ""}`,
      ),
    ],
    DEFAULT_CHARS,
  );
}

// 17. get_class_posts — what class representatives posted in the student's class hubs
export async function classPostsText(userId: string, args: { days?: number }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const days = Math.min(Math.max(args.days ?? 14, 1), 60);
  const hubs = await db.classMember.count({ where: { userId } });
  if (hubs === 0) return "The student isn't in any class hub. Their class representative can share a join code; they join at /class in Orbit.";
  const posts = await upcomingClassPosts(userId, now, new Date(now.getTime() + days * 86400_000));
  if (posts.length === 0) return `No class representative posts for the next ${days} days.`;
  return fit(
    [
      `Class representative posts (real dates the CR announced, not predictions), next ${days} days:`,
      ...posts.map((p) => {
        const kind = p.kind as PostKind;
        const course = courseText(p);
        const whenLine = postWhen({ ...p, kind }, tz);
        return `- [${p.hub.name}] ${KIND_LABEL[kind]}${course ? ` (${course})` : ""}: ${p.title}${whenLine ? `, ${whenLine}` : ""}${p.body ? `. ${p.body.slice(0, 300)}` : ""}`;
      }),
    ],
    DEFAULT_CHARS,
  );
}

// 18. get_sync_status — when Qalam and the LMS last synced
export async function syncStatusText(userId: string, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const lines = await syncLines(userId, now, tz);
  if (lines.length === 0) return "Qalam and the LMS aren't connected to Orbit yet, so nothing has synced. The student connects them in Orbit under Integrations.";
  return [
    `Sync status (now ${when(now, tz)}, ${tz}):`,
    ...lines.map((l) => `- ${l}`),
    "Orbit syncs Qalam about every hour and whenever the student opens Orbit, if the last sync is over 15 minutes old. The LMS syncs through the browser extension while an LMS tab is open. Sync now on Orbit's home page syncs both. Marks and attendance are only as fresh as the Qalam sync.",
  ].join("\n");
}

// 19. get_notifications — the notification bell
export async function notificationsText(userId: string, args: { limit?: number; unseenOnly?: boolean }, now = new Date()): Promise<string> {
  const limit = Math.min(Math.max(args.limit ?? 15, 1), 25);
  const { tz, items } = await bellFor(userId, now);
  const upcoming = items.filter((i) => i.upcoming);
  const updates = items.filter((i) => !i.upcoming && (!args.unseenOnly || !i.seen)).slice(0, limit);
  if (upcoming.length === 0 && updates.length === 0) return args.unseenOnly ? "No unseen notifications in Orbit's bell." : "Orbit's notification bell is empty.";
  const unseen = items.filter((i) => !i.upcoming && !i.seen).length;
  const lines = [`Orbit's notification bell (times in ${tz}). ${unseen} unseen update${unseen === 1 ? "" : "s"}.`];
  if (upcoming.length) lines.push("Coming up:", ...upcoming.map((i) => `- ${i.title}${i.detail ? ` (${i.detail})` : ""}, ${when(new Date(i.at), tz)}`));
  if (updates.length) lines.push(args.unseenOnly ? "Unseen updates, newest first:" : "Updates, newest first:", ...updates.map((i) => `- ${when(new Date(i.at), tz)}${i.seen ? "" : " (unseen)"}: ${i.title}${i.detail ? `. ${i.detail}` : ""}`));
  return fit(lines, DEFAULT_CHARS);
}

// 20. get_new_material — lecture slides, files and links newly added on the LMS
export async function materialText(userId: string, args: { course?: string; days?: number }, now = new Date()): Promise<string> {
  const tz = (await getPrefs(userId)).timezone;
  const days = Math.min(Math.max(args.days ?? 14, 1), 120);
  const courses = args.course ? await db.course.findMany({ where: { userId, ...courseFilter(args.course) }, select: { id: true } }) : null;
  if (courses && courses.length === 0) return `No course matches "${args.course}".`;
  const events = await db.activityEvent.findMany({
    where: { userId, kind: "NEW_MATERIAL", createdAt: { gte: new Date(now.getTime() - days * 86400_000) }, ...(courses ? { courseId: { in: courses.map((c) => c.id) } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  if (events.length === 0)
    return `No new LMS material${args.course ? ` for "${args.course}"` : ""} in the last ${days} days. Orbit notices material added after the extension's first LMS sync; what was already there then isn't listed.`;
  return fit(
    [`${events.length} new LMS material update${events.length === 1 ? "" : "s"} in the last ${days} days, newest first (only the student's own section's):`, ...events.map((e) => `- ${when(e.createdAt, tz)}${e.seenAt ? "" : " (unseen)"}: ${e.title}${e.detail ? `. ${e.detail}` : ""}${e.url ? ` (${e.url})` : ""}`)],
    DEFAULT_CHARS,
  );
}
