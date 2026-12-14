import "server-only";
import { db } from "@/server/db";
import { log } from "@/server/log";
import { getPrefs } from "@/server/prefs";
import { zonedWallTime, parseHm } from "@/domain/time";
import {
  attendance as parseAttendance,
  dashboardCourses,
  gradebook as parseGradebook,
  parseQalamDate,
  results as parseResults,
  timetable as parseTimetable,
  type QalamCategory,
  type QalamCourse,
  type QalamTermResult,
} from "@/domain/qalam-parse";
import { parse } from "node-html-parser";
import type { IntegrationConnection } from "@/generated/prisma/client";
import { getCredential, putCredential } from "../credentials";
import { ProviderAuthError } from "../errors";
import type { SyncCounts } from "../sync";
import { QalamClient, QalamSessionExpired } from "./qalam-client";
import { applyUniversityName } from "@/server/profile";
import { foldLmsDuplicates } from "./lms";
import { pruneClassChanges, syncAnnouncements, syncAssessmentDates, syncCourseOutline, syncDatesheet, syncInvoices, syncNotifications, type Ctx, type CourseRef } from "./qalam-extra";

/**
 * Qalam account sync (student opted in to storing their Qalam password, encrypted).
 * Signs in like a browser, reads the student portal pages and maps them into
 * Orbit models with source QALAM and stable externalIds. Re-syncs update rows
 * in place and remove rows Qalam no longer shows. One page failing yields a
 * PARTIAL sync with a warning, never a total failure.
 */

export type QalamLogin = { username: string; password: string };

const CATEGORY: [RegExp, "QUIZ" | "ASSIGNMENT" | "MIDTERM" | "FINAL" | "LAB" | "PROJECT" | "PRESENTATION"][] = [
  [/quiz/i, "QUIZ"],
  [/assign|homework/i, "ASSIGNMENT"],
  [/mid|oht|one hour/i, "MIDTERM"],
  [/final|end sem|ese/i, "FINAL"],
  [/lab/i, "LAB"],
  [/project/i, "PROJECT"],
  [/presentation|viva/i, "PRESENTATION"],
];
const categoryOf = (name: string) => CATEGORY.find(([re]) => re.test(name))?.[1] ?? "OTHER";
const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
const isMainComponent = (c: string) => /^(lecture|theory|course)$/i.test(c);

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

/** Signed-in client, reusing the stored session cookie and re-logging in when it has expired. */
export async function qalamSession(connectionId: string, fetcher?: typeof fetch): Promise<{ client: QalamClient; dashboard: string }> {
  const login = await getCredential(connectionId, "qalam_login");
  if (!login) throw new ProviderAuthError("No Qalam login is stored. Connect your Qalam account again.");
  const creds = JSON.parse(login.value) as QalamLogin;
  const cookie = await getCredential(connectionId, "session_cookie");
  let client = new QalamClient(fetcher, cookie?.value);
  let dashboard: string;
  try {
    if (!cookie) throw new QalamSessionExpired();
    dashboard = await client.page("/student/dashboard");
  } catch (e) {
    if (!(e instanceof QalamSessionExpired)) throw e;
    client = new QalamClient(fetcher);
    await client.login(creds.username, creds.password);
    dashboard = await client.page("/student/dashboard");
  }
  await putCredential(connectionId, "session_cookie", client.cookieHeader());
  return { client, dashboard };
}

function navPath(dashboardHtml: string, re: RegExp, fallback: string): string {
  for (const a of parse(dashboardHtml).querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    try {
      const u = new URL(href, "https://qalam.nust.edu.pk");
      if (u.origin === "https://qalam.nust.edu.pk" && re.test(u.pathname)) return u.pathname;
    } catch {
      /* ignore */
    }
  }
  return fallback;
}

/**
 * Equal per-item weights inside a Qalam category are used only when they
 * reproduce the category total Qalam itself shows; otherwise weights stay unknown.
 */
export function itemWeights(cat: QalamCategory): (number | null)[] {
  const items = cat.marks.filter((m) => m.max != null && m.max > 0);
  if (cat.weightPct == null || cat.shownPct == null || items.length === 0) return cat.marks.map(() => null);
  const per = cat.weightPct / items.length;
  let contribution = 0;
  for (const m of items) if (m.obtained != null && !m.likelyUnmarked) contribution += (m.obtained / (m.max as number)) * per;
  if (Math.abs(contribution - cat.shownPct) > 0.51) return cat.marks.map(() => null);
  return cat.marks.map((m) => (m.max != null && m.max > 0 ? Math.round(per * 1000) / 1000 : null));
}

/**
 * Qalam's "Grade Pts" column may be quality points (credits × points) or points
 * per credit. Pick the reading that reproduces the SGPA Qalam shows for the term.
 */
export function perCreditPoints(term: QalamTermResult): (number | null)[] {
  const rows = term.courses;
  const asIs = rows.map((r) => r.gradePoints);
  const divided = rows.map((r) => (r.gradePoints != null && r.creditHours ? r.gradePoints / r.creditHours : null));
  const sgpa = (pts: (number | null)[]) => {
    let q = 0;
    let c = 0;
    rows.forEach((r, i) => {
      if (pts[i] != null && r.creditHours) {
        q += (pts[i] as number) * r.creditHours;
        c += r.creditHours;
      }
    });
    return c ? q / c : null;
  };
  if (term.sgpa != null) {
    const a = sgpa(asIs);
    const d = sgpa(divided);
    if (d != null && Math.abs(d - term.sgpa) < 0.015 && !(a != null && Math.abs(a - term.sgpa) < 0.015)) return divided.map((v) => (v == null ? null : Math.round(v * 100) / 100));
    if (a != null && Math.abs(a - term.sgpa) < 0.015) return asIs;
  }
  // No SGPA to check against: values above 4.0 can only be quality points.
  return rows.map((r, i) => (r.gradePoints != null && r.gradePoints > 4 && r.creditHours ? Math.round((divided[i] as number) * 100) / 100 : asIs[i]));
}

async function upsertCourse(userId: string, c: QalamCourse, now: Date): Promise<{ id: string; created: boolean }> {
  const externalId = `qalam:course:${c.qalamId}`;
  const own = await db.course.findUnique({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, select: { id: true } });
  const fill = { instructor: c.instructor ?? undefined, creditHours: c.creditHours ?? undefined, term: c.term ?? undefined };
  if (own) {
    await db.course.update({ where: { id: own.id }, data: { name: c.name, code: c.code ?? undefined, ...fill, syncedAt: now } });
    return { id: own.id, created: false };
  }
  // Merge with a course the student already has (manual, LMS, CSV) instead of duplicating it.
  const existing = await db.course.findFirst({
    where: { userId, archived: false, OR: [...(c.code ? [{ code: { equals: c.code, mode: "insensitive" as const } }] : []), { name: { equals: c.name, mode: "insensitive" as const } }] },
  });
  if (existing) {
    await db.course.update({
      where: { id: existing.id },
      data: {
        code: existing.code ?? c.code ?? null,
        instructor: existing.instructor ?? c.instructor ?? null,
        creditHours: existing.creditHours ?? c.creditHours ?? null,
        term: existing.term ?? c.term ?? null,
      },
    });
    return { id: existing.id, created: false };
  }
  const row = await db.course.create({ data: { userId, name: c.name, code: c.code ?? null, ...fill, source: "QALAM", externalId, syncedAt: now } });
  return { id: row.id, created: true };
}

export async function syncQalam(connection: IntegrationConnection, fetcher?: typeof fetch): Promise<SyncCounts> {
  const userId = connection.userId;
  const tz = (await getPrefs(userId)).timezone;
  const now = new Date();
  const warnings: string[] = [];
  let created = 0;
  let updated = 0;
  const tally = (wasNew: boolean) => (wasNew ? created++ : updated++);

  const { client, dashboard } = await qalamSession(connection.id, fetcher);
  await applyUniversityName(userId, await client.accountName(dashboard).catch(() => null));
  const courses = dashboardCourses(dashboard);
  const courseIds = new Map<string, string>(); // qalamId → Orbit course id
  for (const c of courses) {
    const r = await upsertCourse(userId, c, now);
    courseIds.set(c.qalamId, r.id);
    tally(r.created);
  }

  const note = (what: string, e: unknown) => {
    if (e instanceof ProviderAuthError) throw e;
    warnings.push(`${what}: ${e instanceof Error ? e.message : "failed"}`);
  };

  const ctx: Ctx = { userId, tz, now, client, tally, warn: (what, e) => note(what, e) };
  const refs: CourseRef[] = courses.map((c) => ({ id: courseIds.get(c.qalamId)!, qalamId: c.qalamId, name: c.name, code: c.code ?? null }));

  await mapLimit(courses, 4, async (c) => {
    const courseId = courseIds.get(c.qalamId)!;
    const ref = refs.find((r) => r.qalamId === c.qalamId)!;
    // Official weightages and outline (refreshed every few days).
    await syncCourseOutline(ctx, ref).catch((e) => note(`${c.name} outline`, e));
    // Quiz and exam dates Qalam lists for the course.
    await syncAssessmentDates(ctx, ref).catch((e) => note(`${c.name} assessment dates`, e));
    // Attendance
    try {
      const comps = parseAttendance(await client.page(`/student/course/attendance/${c.qalamId}`));
      const keep: string[] = [];
      for (const comp of comps) {
        const seenPerDay = new Map<string, number>();
        for (const row of comp.rows) {
          const d = parseQalamDate(row.date)!;
          const day = `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
          const n = (seenPerDay.get(day) ?? 0) + 1;
          seenPerDay.set(day, n);
          const externalId = `qalam:att:${c.qalamId}:${comp.component}:${day}:${n}`;
          keep.push(externalId);
          const date = zonedWallTime(d, (row.time ? parseHm(row.time) : null) ?? 12 * 60 + n, tz);
          const data = { courseId, date, status: row.status, sessions: 1, fine: row.fine ?? null, note: isMainComponent(comp.component) ? null : comp.component, syncedAt: now };
          const prev = await db.attendanceRecord.findUnique({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, select: { id: true } });
          await db.attendanceRecord.upsert({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, create: { userId, source: "QALAM", externalId, ...data }, update: data });
          tally(!prev);
        }
        if (comp.rows.length === 0 && comp.conducted) {
          warnings.push(`${c.name} (${comp.component}): Qalam shows ${comp.attended}/${comp.conducted} classes attended but no per-class list, so Orbit can't show this attendance yet.`);
        }
      }
      await db.attendanceRecord.deleteMany({ where: { userId, courseId, source: "QALAM", externalId: { notIn: keep } } });
    } catch (e) {
      note(`${c.name} attendance`, e);
    }
    // Gradebook
    try {
      const cats = parseGradebook(await client.page(`/student/course/gradebook/${c.qalamId}`));
      const totalWeight = cats.reduce((s, k) => s + (k.weightPct ?? 0), 0);
      const weightsUsable = totalWeight <= 100.5;
      const keep: string[] = [];
      for (const cat of cats) {
        const weights = weightsUsable ? itemWeights(cat) : cat.marks.map(() => null);
        for (const [i, m] of cat.marks.entries()) {
          if (m.max == null || m.max <= 0) continue;
          const externalId = `qalam:mark:${c.qalamId}:${cat.component}:${cat.name}:${m.title}`;
          keep.push(externalId);
          const unmarked = m.likelyUnmarked || m.obtained == null;
          const data = {
            courseId,
            title: isMainComponent(cat.component) ? m.title : `${m.title} (${cat.component})`,
            category: (isMainComponent(cat.component) ? categoryOf(cat.name) : categoryOf(`${cat.name} ${cat.component}`)) as "OTHER",
            obtainedMarks: unmarked ? null : m.obtained,
            maxMarks: m.max,
            weightPct: weights[i],
            categoryName: isMainComponent(cat.component) ? cat.name : `${cat.name} (${cat.component})`,
            categoryWeightPct: cat.weightPct,
            categoryShownPct: cat.shownPct,
            classAverage: unmarked ? null : m.classAverage,
            classAverageSrc: !unmarked && m.classAverage != null ? ("QALAM" as const) : null,
            syncedAt: now,
          };
          const prev = await db.assessment.findUnique({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, select: { id: true, obtainedMarks: true, gradedAt: true } });
          const gradedAt = data.obtainedMarks == null ? null : prev && prev.obtainedMarks === data.obtainedMarks && prev.gradedAt ? prev.gradedAt : now;
          await db.assessment.upsert({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, create: { userId, source: "QALAM", externalId, ...data, gradedAt }, update: { ...data, gradedAt } });
          tally(!prev);
        }
      }
      await db.assessment.deleteMany({ where: { userId, courseId, source: "QALAM", externalId: { notIn: keep } } });
    } catch (e) {
      note(`${c.name} marks`, e);
    }
  });

  // Timetable
  try {
    const classes = parseTimetable(await client.page(navPath(dashboard, /^\/student\/(?:class\/schedule|timetable|schedule)\/?$/, "/student/class/schedule")));
    if (classes.length) {
      const keep: string[] = [];
      for (const k of classes) {
        const base = norm(k.course.replace(/\blab\b/i, ""));
        const match =
          (k.code && courses.find((c) => c.code && norm(c.code) === norm(k.code!))) ||
          courses.find((c) => norm(c.name) === base || norm(c.name).includes(base) || base.includes(norm(c.name)) || (c.code && norm(k.course).includes(norm(c.code))));
        const kind = k.kind ?? (/\blab\b/i.test(k.course) ? "LAB" : "LECTURE");
        // Lecture and lab of a course share its name on Qalam; the kind keeps them apart.
        const externalId = `qalam:tt:${k.dayOfWeek}:${k.start}:${norm(k.course)}${k.kind === "LAB" && !/\blab\b/i.test(k.course) ? ":lab" : ""}`;
        keep.push(externalId);
        const data = {
          courseId: match ? courseIds.get(match.qalamId)! : null,
          title: kind === "LAB" && !/\blab\b/i.test(k.course) ? `${k.course} Lab` : k.course,
          kind,
          dayOfWeek: k.dayOfWeek,
          startTime: k.start,
          endTime: k.end,
          timezone: tz,
          room: k.room ?? null,
          instructor: k.instructor ?? null,
          section: k.section?.trim().slice(0, 120) || null,
          syncedAt: now,
        };
        const prev = await db.timetableEntry.findUnique({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, select: { id: true } });
        await db.timetableEntry.upsert({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, create: { userId, source: "QALAM", externalId, ...data }, update: data });
        tally(!prev);
      }
      await db.timetableEntry.deleteMany({ where: { userId, source: "QALAM", externalId: { notIn: keep } } });
    }
  } catch (e) {
    note("Timetable", e);
  }

  // Announcements and notifications (after the timetable, so make-up/cancelled classes can match it)
  await mapLimit(refs, 4, (r) => syncAnnouncements(ctx, r).catch((e) => note(`${r.name} announcements`, e)));
  await syncNotifications(ctx, refs).catch((e) => note("Notifications", e));
  await pruneClassChanges(userId);
  await syncDatesheet(ctx, refs).catch((e) => note("Exam datesheet", e));
  await syncInvoices(ctx, "FEE").catch((e) => note("Invoices", e));
  // Mess invoices exist only for hostel students; the page's layout isn't confirmed, so a miss is logged, not shown.
  await syncInvoices(ctx, "MESS").catch((e) => log.info("qalam.mess_invoices_skipped", { error: e instanceof Error ? e.message : String(e) }));

  // Results (official grades from previous terms)
  try {
    const terms = parseResults(await client.page(navPath(dashboard, /^\/student\/results\/?$/, "/student/results/")));
    for (const term of terms) {
      const points = perCreditPoints(term);
      for (const [i, r] of term.courses.entries()) {
        const key = norm(r.course);
        let course = await db.course.findFirst({ where: { userId, name: { equals: r.course, mode: "insensitive" } }, select: { id: true, creditHours: true } });
        if (!course) {
          const externalId = `qalam:course:name:${key}`;
          course = await db.course.upsert({
            where: { userId_source_externalId: { userId, source: "QALAM", externalId } },
            create: { userId, name: r.course, creditHours: r.creditHours, term: term.term, archived: true, source: "QALAM", externalId, syncedAt: now },
            update: {},
            select: { id: true, creditHours: true },
          });
        }
        if (course.creditHours == null && r.creditHours != null) await db.course.update({ where: { id: course.id }, data: { creditHours: r.creditHours } });
        const externalId = `qalam:res:${norm(term.term)}:${key}`;
        const data = { courseId: course.id, term: term.term, letter: r.grade, gradePoints: points[i], syncedAt: now };
        const prev = await db.grade.findUnique({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, select: { id: true } });
        await db.grade.upsert({ where: { userId_source_externalId: { userId, source: "QALAM", externalId } }, create: { userId, source: "QALAM", externalId, ...data }, update: data });
        tally(!prev);
      }
    }
  } catch (e) {
    note("Results", e);
  }

  await putCredential(connection.id, "session_cookie", client.cookieHeader());
  // LMS copies of these courses ("CS-110-F'26 DE …") fold into the Qalam ones.
  try {
    await foldLmsDuplicates(userId);
  } catch (e) {
    log.warn("qalam.fold_lms_failed", { error: e });
  }
  return { created, updated, warnings: warnings.length ? warnings : undefined };
}

