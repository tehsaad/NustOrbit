import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { addDaysYmd, parseHm, ymdDayOfWeek, zonedWallTime } from "@/domain/time";
import { parseQalamDate } from "@/domain/qalam-parse";
import {
  assessmentSchedule,
  classChangeFromText,
  courseAnnouncements,
  courseOutline,
  datesheet,
  gradePolicy,
  invoiceState,
  invoices as parseInvoices,
  notifications as parseNotifications,
  parseQalamDateTime,
  type ClassChange,
  type QalamWeightage,
} from "@/domain/qalam-pages";
import type { Prisma } from "@/generated/prisma/client";
import type { QalamClient } from "./qalam-client";

/**
 * The Qalam pages beyond marks/attendance/timetable/results: official
 * weightages and outline, quiz and exam dates, announcements, notifications,
 * the exam datesheet, fee and mess invoices, and the make-up, cancelled or
 * rescheduled classes those notices announce. Everything is stored as Qalam
 * shows it; rows Qalam no longer shows are removed.
 */

export type Ctx = {
  userId: string;
  tz: string;
  now: Date;
  client: QalamClient;
  tally: (wasNew: boolean) => void;
  warn: (what: string, e: unknown) => void;
};

export type CourseRef = { id: string; qalamId: string; name: string; code?: string | null };

const hash = (...parts: (string | null | undefined)[]) => createHash("sha256").update(parts.map((p) => p ?? "").join("|").toLowerCase()).digest("hex").slice(0, 20);
const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
/** Outline and weightages rarely change; read them at most every few days. */
const OUTLINE_MAX_AGE_MS = 3 * 86400_000;

function at(s: string | null | undefined, tz: string): { date: Date; allDay: boolean } | null {
  const p = parseQalamDateTime(s);
  if (!p) return null;
  return p.minutes == null ? { date: zonedWallTime(p.date, 0, tz), allDay: true } : { date: zonedWallTime(p.date, p.minutes, tz), allDay: false };
}

const assessmentKind = (type: string | null, name: string): "QUIZ" | "EXAM" | null => {
  const t = `${type ?? ""} ${name}`;
  if (/quiz/i.test(t)) return "QUIZ";
  if (/\bmid|final|\boht\b|one\s*hour|\bexam|sessional|\bese\b/i.test(t)) return "EXAM";
  return null;
};

async function upsertBy<T extends { id: string }>(
  find: () => Promise<T | null>,
  create: () => Promise<unknown>,
  update: (row: T) => Promise<unknown>,
): Promise<boolean> {
  const prev = await find();
  if (prev) await update(prev);
  else await create();
  return !prev;
}

// ── Per course ─────────────────────────────────────────

/** Official weightages (grade points page, with outline's "Consider Top") and the outline itself. */
export async function syncCourseOutline(ctx: Ctx, c: CourseRef): Promise<void> {
  const { userId, now } = ctx;
  const fresh = await db.courseWeightage.findFirst({ where: { userId, courseId: c.id, source: "QALAM", syncedAt: { gt: new Date(now.getTime() - OUTLINE_MAX_AGE_MS) } }, select: { id: true } });
  if (fresh) return;
  let policy: QalamWeightage[] = [];
  let outline: ReturnType<typeof courseOutline> = [];
  try {
    policy = gradePolicy(await ctx.client.page(`/student/course/gradepoints/${c.qalamId}`));
  } catch (e) {
    ctx.warn(`${c.name} grading policy`, e);
  }
  try {
    outline = courseOutline(await ctx.client.page(`/student/course/outline/${c.qalamId}`));
  } catch (e) {
    ctx.warn(`${c.name} course outline`, e);
  }
  // Grade points page is the fuller source (ranges, counting rule); the outline adds "Consider Top" or stands in.
  const fromOutline = outline.flatMap((o) => o.weightages);
  const rows = policy.length ? policy : fromOutline;
  if (rows.length) {
    const keep: string[] = [];
    for (const w of rows) {
      const top = w.considerTop ?? fromOutline.find((o) => o.component === w.component && norm(o.type) === norm(w.type))?.considerTop ?? null;
      const externalId = `qalam:wt:${c.qalamId}:${norm(w.component)}:${norm(w.type)}`;
      keep.push(externalId);
      const data = {
        courseId: c.id,
        component: w.component,
        type: w.type,
        weightPct: w.weightPct,
        rangeMinPct: w.rangeMin ?? null,
        rangeMaxPct: w.rangeMax ?? null,
        consideration: w.consideration ?? null,
        considerTop: top,
        syncedAt: now,
      };
      const where = { userId_source_externalId: { userId, source: "QALAM" as const, externalId } };
      ctx.tally(
        await upsertBy(
          () => db.courseWeightage.findUnique({ where, select: { id: true } }),
          () => db.courseWeightage.create({ data: { userId, source: "QALAM", externalId, ...data } }),
          () => db.courseWeightage.update({ where, data }),
        ),
      );
    }
    await db.courseWeightage.deleteMany({ where: { userId, courseId: c.id, source: "QALAM", externalId: { notIn: keep } } });
  }
  if (outline.length) {
    const json = outline.map((o) => ({ component: o.component, books: o.books, webResources: o.webResources, clos: o.clos, weeks: o.weeks }));
    await db.course.update({ where: { id: c.id }, data: { outline: json as unknown as Prisma.InputJsonValue } });
  }
}

/** Quiz and exam dates from the course's assessment list. Assignments stay with the LMS. */
export async function syncAssessmentDates(ctx: Ctx, c: CourseRef): Promise<void> {
  const { userId, now, tz } = ctx;
  const list = assessmentSchedule(await ctx.client.page(`/student/course/assessment/${c.qalamId}`));
  const keep: string[] = [];
  for (const a of list) {
    const kind = assessmentKind(a.type, a.name);
    if (!kind) continue;
    const when = at(a.date, tz) ?? at(a.due, tz);
    if (!when) continue;
    const externalId = `qalam:asmt:${c.qalamId}:${norm(a.component)}:${norm(a.name)}`;
    keep.push(externalId);
    const isMain = /^(lecture|theory|course)$/i.test(a.component);
    const data = {
      courseId: c.id,
      title: isMain ? a.name : `${a.name} (${a.component})`,
      description: [a.type && `Type on Qalam: ${a.type}`, a.due && `Due on Qalam: ${a.due}`].filter(Boolean).join("\n") || null,
      startsAt: when.date,
      endsAt: when.allDay ? new Date(when.date.getTime() + 86400_000) : when.date,
      allDay: when.allDay,
      kind,
      readOnly: true,
      url: `https://qalam.nust.edu.pk/student/course/assessment/${c.qalamId}`,
      syncStatus: "SYNCED" as const,
      syncedAt: now,
    };
    const where = { userId_source_externalId: { userId, source: "QALAM" as const, externalId } };
    ctx.tally(
      await upsertBy(
        () => db.calendarEvent.findUnique({ where, select: { id: true } }),
        () => db.calendarEvent.create({ data: { userId, source: "QALAM", externalId, ...data } }),
        () => db.calendarEvent.update({ where, data }),
      ),
    );
  }
  await db.calendarEvent.deleteMany({ where: { userId, courseId: c.id, source: "QALAM", externalId: { startsWith: `qalam:asmt:${c.qalamId}:`, notIn: keep } } });
}

/** Course announcements, and any make-up/cancelled class they announce. */
export async function syncAnnouncements(ctx: Ctx, c: CourseRef): Promise<void> {
  const { userId, now, tz } = ctx;
  const list = courseAnnouncements(await ctx.client.page(`/student/course/info/${c.qalamId}`));
  const keep: string[] = [];
  for (const a of list) {
    const externalId = `qalam:ann:${c.qalamId}:${hash(a.subject, a.date, a.description)}`;
    keep.push(externalId);
    const posted = at(a.date, tz);
    const data = { courseId: c.id, kind: "COURSE_ANNOUNCEMENT" as const, title: a.subject, body: a.description, postedAt: posted?.date ?? null, attachmentUrl: a.attachmentUrl, syncedAt: now };
    await upsertNotice(ctx, externalId, data);
    await applyClassChange(ctx, externalId, classChangeFromText(a.subject, a.description), c.id);
  }
  await db.notice.deleteMany({ where: { userId, courseId: c.id, source: "QALAM", kind: "COURSE_ANNOUNCEMENT", externalId: { notIn: keep } } });
}

async function upsertNotice(ctx: Ctx, externalId: string, data: Omit<Prisma.NoticeUncheckedCreateInput, "userId" | "externalId" | "source">) {
  const where = { userId_source_externalId: { userId: ctx.userId, source: "QALAM" as const, externalId } };
  ctx.tally(
    await upsertBy(
      () => db.notice.findUnique({ where, select: { id: true } }),
      () => db.notice.create({ data: { userId: ctx.userId, source: "QALAM", externalId, ...data } }),
      () => db.notice.update({ where, data }),
    ),
  );
}

// ── Make-up / cancelled / rescheduled classes ──────────

/**
 * Turns a class change a notice announces into a timetable override. A
 * cancellation marks the matching weekly class on that day; a make-up or the
 * new time of a rescheduled class is added as an extra session, which needs a
 * start time from the notice. When the notice gives no end time, the course's
 * usual class length on the timetable is used and the session says so.
 */
async function applyClassChange(ctx: Ctx, noticeId: string, change: ClassChange | null, courseId: string | null) {
  const { userId, tz } = ctx;
  const externalId = `qalam:cls:${noticeId}`;
  if (!change || !courseId) {
    await db.classSession.deleteMany({ where: { userId, source: "QALAM", externalId } });
    return;
  }
  const slots = await db.timetableEntry.findMany({ where: { userId, courseId }, orderBy: { startTime: "asc" } });
  const course = await db.course.findUnique({ where: { id: courseId }, select: { name: true, code: true } });
  const label = course?.code ?? course?.name ?? "Class";

  if (change.kind === "CANCELLED") {
    const day = slots.filter((s) => s.dayOfWeek === ymdDayOfWeek(change.date) && (!change.start || s.startTime === change.start));
    if (day.length === 0) return;
    const s = day[0];
    const startsAt = zonedWallTime(change.date, parseHm(s.startTime)!, s.timezone);
    const endsAt = zonedWallTime(change.date, parseHm(s.endTime)!, s.timezone);
    await upsertSession(ctx, externalId, { timetableEntryId: s.id, courseId, startsAt, endsAt, status: "CANCELLED", title: s.title, room: s.room, note: "Cancelled (Qalam notice)" });
    return;
  }
  if (!change.start) {
    await db.classSession.deleteMany({ where: { userId, source: "QALAM", externalId } });
    return;
  }
  const startMin = parseHm(change.start)!;
  let endMin = change.end ? parseHm(change.end)! : null;
  let note = change.kind === "MAKEUP" ? "Make-up class (Qalam notice)" : "Rescheduled class (Qalam notice)";
  if (endMin == null) {
    const usual = slots[0];
    endMin = usual ? startMin + (parseHm(usual.endTime)! - parseHm(usual.startTime)!) : startMin + 60;
    note += usual ? "; end time not given, shown with the usual class length" : "; end time not given, shown as 1 hour";
  }
  const startsAt = zonedWallTime(change.date, startMin, tz);
  const endsAt = zonedWallTime(endMin >= 24 * 60 ? addDaysYmd(change.date, 1) : change.date, endMin % (24 * 60), tz);
  await upsertSession(ctx, externalId, { timetableEntryId: null, courseId, startsAt, endsAt, status: "SCHEDULED", title: `${label} ${change.kind === "MAKEUP" ? "make-up" : "rescheduled"} class`, room: change.room, note });
}

async function upsertSession(ctx: Ctx, externalId: string, data: Omit<Prisma.ClassSessionUncheckedCreateInput, "userId" | "externalId" | "source">) {
  const where = { userId_source_externalId: { userId: ctx.userId, source: "QALAM" as const, externalId } };
  ctx.tally(
    await upsertBy(
      () => db.classSession.findUnique({ where, select: { id: true } }),
      () => db.classSession.create({ data: { userId: ctx.userId, source: "QALAM", externalId, ...data, syncedAt: ctx.now } }),
      () => db.classSession.update({ where, data: { ...data, syncedAt: ctx.now } }),
    ),
  );
}

/** The course a portal-wide notice is about, when it names exactly one by code or name. */
function courseInText(text: string, courses: CourseRef[]): string | null {
  const t = norm(text);
  const hits = courses.filter((c) => (c.code && t.includes(norm(c.code))) || (norm(c.name).length > 4 && t.includes(norm(c.name))));
  return hits.length === 1 ? hits[0].id : null;
}

// ── Portal-wide pages ──────────────────────────────────

export async function syncNotifications(ctx: Ctx, courses: CourseRef[]): Promise<void> {
  const { userId, now, tz } = ctx;
  const list = parseNotifications(await ctx.client.page("/student/notifications"));
  const keep: string[] = [];
  for (const n of list) {
    const externalId = `qalam:notif:${hash(n.postedAt, n.title)}`;
    keep.push(externalId);
    const courseId = courseInText(`${n.title} ${n.body ?? ""}`, courses);
    await upsertNotice(ctx, externalId, { courseId, kind: "NOTIFICATION", title: n.title, body: n.body, postedAt: at(n.postedAt, tz)?.date ?? null, attachmentUrl: null, syncedAt: now });
    await applyClassChange(ctx, externalId, classChangeFromText(n.title, n.body), courseId);
  }
  await db.notice.deleteMany({ where: { userId, source: "QALAM", kind: "NOTIFICATION", externalId: { notIn: keep } } });
}

export async function syncDatesheet(ctx: Ctx, courses: CourseRef[]): Promise<void> {
  const { userId, now, tz } = ctx;
  const exams = datesheet(await ctx.client.page("/student/exam/datesheet"));
  const keep: string[] = [];
  for (const e of exams) {
    const d = parseQalamDate(e.date);
    if (!d) continue;
    const externalId = `qalam:exam:${hash(e.course, e.code, e.date, e.kind)}`;
    keep.push(externalId);
    const courseId = (e.code && courses.find((c) => c.code && norm(c.code) === norm(e.code!))?.id) || courseInText(`${e.code ?? ""} ${e.course}`, courses);
    const allDay = !e.start;
    const startsAt = zonedWallTime(d, e.start ? parseHm(e.start)! : 0, tz);
    const endsAt = allDay ? new Date(startsAt.getTime() + 86400_000) : e.end ? zonedWallTime(d, parseHm(e.end)!, tz) : startsAt;
    const data = {
      courseId,
      title: `${e.kind ? `${e.kind}: ` : "Exam: "}${e.course}`,
      description: [e.seat && `Seat: ${e.seat}`, !e.end && e.start ? "End time not shown on the datesheet." : null].filter(Boolean).join("\n") || null,
      location: e.venue,
      startsAt,
      endsAt,
      allDay,
      kind: "EXAM" as const,
      readOnly: true,
      url: "https://qalam.nust.edu.pk/student/exam/datesheet",
      syncStatus: "SYNCED" as const,
      syncedAt: now,
    };
    const where = { userId_source_externalId: { userId, source: "QALAM" as const, externalId } };
    ctx.tally(
      await upsertBy(
        () => db.calendarEvent.findUnique({ where, select: { id: true } }),
        () => db.calendarEvent.create({ data: { userId, source: "QALAM", externalId, ...data } }),
        () => db.calendarEvent.update({ where, data }),
      ),
    );
  }
  await db.calendarEvent.deleteMany({ where: { userId, source: "QALAM", externalId: { startsWith: "qalam:exam:", notIn: keep } } });
}

export async function syncInvoices(ctx: Ctx, category: "FEE" | "MESS"): Promise<void> {
  const { userId, now, tz } = ctx;
  const list = parseInvoices(await ctx.client.page(category === "FEE" ? "/student/invoices" : "/student/messinvoices"));
  const keep: string[] = [];
  const day = (s: string | null) => {
    const d = s ? parseQalamDate(s) : null;
    return d ? zonedWallTime(d, 12 * 60, tz) : null;
  };
  for (const inv of list) {
    const externalId = `qalam:inv:${category.toLowerCase()}:${inv.challanId}`;
    keep.push(externalId);
    const data = {
      challanId: inv.challanId,
      category,
      type: inv.type,
      term: inv.term,
      semester: inv.semester,
      invoiceDate: day(inv.invoiceDate),
      dueDate: day(inv.dueDate),
      paidDate: day(inv.paidDate),
      amount: inv.amount,
      scholarshipPct: inv.scholarshipPct,
      statusText: inv.status,
      state: invoiceState(inv),
      syncedAt: now,
    };
    const where = { userId_source_externalId: { userId, source: "QALAM" as const, externalId } };
    ctx.tally(
      await upsertBy(
        () => db.invoice.findUnique({ where, select: { id: true } }),
        () => db.invoice.create({ data: { userId, source: "QALAM", externalId, ...data } }),
        () => db.invoice.update({ where, data }),
      ),
    );
  }
  await db.invoice.deleteMany({ where: { userId, source: "QALAM", category, externalId: { notIn: keep } } });
}

/** Removes make-up/cancelled classes whose notice is no longer on Qalam. */
export async function pruneClassChanges(userId: string) {
  const live = await db.notice.findMany({ where: { userId, source: "QALAM" }, select: { externalId: true } });
  await db.classSession.deleteMany({ where: { userId, source: "QALAM", externalId: { notIn: live.map((n) => `qalam:cls:${n.externalId}`) } } });
}
