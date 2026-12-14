import "server-only";
import { db } from "@/server/db";
import { parseIcs, type ParsedEvent } from "@/domain/ics";
import { getCredential } from "../credentials";
import { fetchAllowedText, LEGACY_TLS_MESSAGE, legacyTlsAllowed, legacyTlsRequest } from "../safe-fetch";
import { ProviderAuthError, ProviderConfigError, ProviderUnavailableError } from "../errors";
import type { SyncCounts } from "../sync";
import type { IntegrationConnection } from "@/generated/prisma/client";
import { applyUniversityName } from "@/server/profile";
import { sectionLetters } from "@/domain/lms-section";
import { courseCodeKey } from "@/domain/names";

/**
 * NUST LMS adapter. Public sources indicate the LMS is Moodle-based (not
 * verified from this environment). Two authorized access paths are supported:
 *  1. The student's personal calendar export URL (Moodle "Export calendar").
 *  2. A Moodle web-service token the student generates under
 *     Preferences → Security keys, only if the site administrators allow it.
 * Orbit never collects the student's LMS password.
 */
export interface LmsProvider {
  listCourses(): Promise<LmsCourse[]>;
  listDeadlines(): Promise<LmsDeadline[]>;
  listAssignments?(): Promise<LmsAssignment[]>;
  listGrades?(courseExternalIds: string[]): Promise<LmsGradeItem[]>;
  /** The student's full name as the LMS shows it, when the provider can tell. */
  accountName?(): Promise<string | null>;
}

export type LmsCourse = { externalId: string; code?: string; name: string; url?: string };
export type LmsDeadline = { externalId: string; title: string; courseExternalId?: string; startsAt: Date; endsAt: Date; kind: ParsedEvent["kind"]; description?: string; url?: string };
export type LmsAssignment = {
  externalId: string;
  courseExternalId: string;
  title: string;
  dueAt: Date | null;
  opensAt?: Date | null;
  url?: string;
  maxMarks?: number | null;
  submissionStatus?: "NOT_SUBMITTED" | "SUBMITTED" | "GRADED" | "UNKNOWN";
  submittedAt?: Date | null;
  grade?: number | null;
  feedback?: string | null;
  /** Sections the activity is for ("D", "A,B"); null = everyone. Defaults to letters in the title. */
  section?: string | null;
};
export type LmsGradeItem = { externalId: string; courseExternalId: string; title: string; obtained: number | null; max: number; weightPct: number | null };

export function lmsAllowedHosts(): string[] {
  return (process.env.LMS_ALLOWED_HOSTS ?? "lms.nust.edu.pk").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
}

export function lmsBaseUrl(): string {
  return `https://${lmsAllowedHosts()[0]}`;
}

/** Moodle returns names with HTML entities (e.g. "Calculus &amp; Geometry"); decode the common ones. */
function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .trim();
}

/** Runs `fn` over `items` with at most `limit` in flight, preserving order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Exchanges a Moodle username + password for a web-service token via the
 * official `login/token.php` endpoint (the same mechanism the Moodle mobile
 * app uses). Since December 2026 NUST has `enablemobilewebservice` off and signs
 * in through ams.nust.edu.pk instead, so this is checked first. The password is used
 * for this single request and is never stored or logged — only the returned
 * token is persisted (encrypted) by the caller.
 */
export const LMS_APP_LOGIN_OFF =
  "NUST has switched off app sign-in for the LMS: it now signs in only through ams.nust.edu.pk, which asks you to prove you're human, so Orbit can't sign in for you. Connect the LMS with your calendar link instead (on the LMS: Calendar → Export calendar → Get calendar URL).";

/**
 * Whether the LMS accepts Moodle mobile-app logins (login/token.php), read from its
 * public site settings, the same check the Moodle app makes. Null if the LMS couldn't be asked.
 */
export async function lmsAppLoginEnabled(baseUrl: string): Promise<boolean | null> {
  const endpoint = new URL(`${baseUrl}/lib/ajax/service-nologin.php?info=tool_mobile_get_public_config`);
  const body = JSON.stringify([{ index: 0, methodname: "tool_mobile_get_public_config", args: {} }]);
  const headers = { "Content-Type": "application/json" };
  try {
    const text = legacyTlsAllowed()
      ? (await legacyTlsRequest(endpoint, { method: "POST", body, headers })).text
      : await (await fetch(endpoint, { method: "POST", body, headers, redirect: "manual", signal: AbortSignal.timeout(15_000) })).text();
    const data = (JSON.parse(text) as { data?: { enablewebservices?: number; enablemobilewebservice?: number } }[])[0]?.data;
    if (!data) return null;
    return data.enablewebservices === 1 && data.enablemobilewebservice === 1;
  } catch {
    return null;
  }
}

export async function exchangeMoodleToken(baseUrl: string, username: string, password: string): Promise<string> {
  // Don't send the password anywhere if the LMS has app sign-in switched off.
  if ((await lmsAppLoginEnabled(baseUrl)) === false) throw new ProviderConfigError(LMS_APP_LOGIN_OFF);
  const endpoint = new URL(`${baseUrl}/login/token.php`);
  const body = new URLSearchParams({ username, password, service: "moodle_mobile_app" }).toString();
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  let status: number;
  let text: string;
  try {
    if (legacyTlsAllowed()) {
      const r = await legacyTlsRequest(endpoint, { method: "POST", body, headers });
      status = r.status;
      text = r.text;
    } else {
      const res = await fetch(endpoint, { method: "POST", body, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
      status = res.status;
      text = await res.text();
    }
  } catch (e) {
    if (/unsafe legacy renegotiation/i.test(String((e as { cause?: Error })?.cause?.message ?? (e as Error)?.message))) throw new ProviderConfigError(LEGACY_TLS_MESSAGE);
    throw new ProviderUnavailableError("The LMS did not respond.");
  }
  if (status < 200 || status >= 300) throw new ProviderUnavailableError(`The LMS returned HTTP ${status}.`);
  let json: { token?: string; error?: string; errorcode?: string };
  try {
    json = JSON.parse(text);
  } catch {
    throw new ProviderUnavailableError("The LMS returned an unexpected response.");
  }
  if (json.token) return json.token;
  // invalidlogin = wrong credentials; other codes usually mean the mobile service is blocked for this account.
  if (json.errorcode === "invalidlogin") throw new ProviderAuthError("The LMS rejected that username or password.");
  throw new ProviderConfigError(json.error ? `LMS: ${json.error}` : "The LMS would not issue a token for this account.");
}

/** Calendar-feed based provider (deadlines + courses inferred from event categories). */
export class MoodleCalendarFeedProvider implements LmsProvider {
  private events: ParsedEvent[] | null = null;
  constructor(private readonly load: () => Promise<string>) {}

  private async all(): Promise<ParsedEvent[]> {
    if (!this.events) {
      const body = await this.load();
      try {
        this.events = parseIcs(body);
      } catch {
        throw new ProviderConfigError("The LMS did not return a calendar. The export link may have expired; create a new one in LMS → Calendar → Export.");
      }
    }
    return this.events;
  }

  async listCourses(): Promise<LmsCourse[]> {
    const seen = new Map<string, LmsCourse>();
    for (const e of await this.all()) {
      const cat = e.categories[0];
      if (cat && !seen.has(cat)) seen.set(cat, { externalId: cat, code: cat, name: cat });
    }
    return [...seen.values()];
  }

  async listDeadlines(): Promise<LmsDeadline[]> {
    return (await this.all()).map((e) => ({
      externalId: e.uid,
      title: e.title,
      courseExternalId: e.categories[0],
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      kind: e.kind,
      description: e.description,
      url: e.url,
    }));
  }
}

type MoodleError = { exception?: string; errorcode?: string; message?: string };

/** Moodle REST web-service client (only usable with a student-generated token). */
export class MoodleWebServiceProvider implements LmsProvider {
  private userId: number | null = null;
  private fullName: string | null = null;
  constructor(private readonly baseUrl: string, private readonly token: string) {}

  private async call<T>(wsfunction: string, params: Record<string, string | number> = {}): Promise<T> {
    const body = new URLSearchParams({ wstoken: this.token, wsfunction, moodlewsrestformat: "json" });
    for (const [k, v] of Object.entries(params)) body.set(k, String(v));
    const endpoint = new URL(`${this.baseUrl}/webservice/rest/server.php`);
    let status: number;
    let text: string;
    try {
      if (legacyTlsAllowed()) {
        const r = await legacyTlsRequest(endpoint, { method: "POST", body: body.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
        status = r.status;
        text = r.text;
      } else {
        const res = await fetch(endpoint, { method: "POST", body, redirect: "manual", signal: AbortSignal.timeout(15_000) });
        status = res.status;
        text = await res.text();
      }
    } catch (e) {
      if (/unsafe legacy renegotiation/i.test(String((e as { cause?: Error })?.cause?.message ?? (e as Error)?.message))) throw new ProviderConfigError(LEGACY_TLS_MESSAGE);
      throw new ProviderUnavailableError("The LMS did not respond.");
    }
    if (status < 200 || status >= 300) throw new ProviderUnavailableError(`The LMS returned HTTP ${status}.`);
    let json: T & MoodleError;
    try {
      json = JSON.parse(text) as T & MoodleError;
    } catch {
      throw new ProviderUnavailableError("The LMS returned an unexpected response.");
    }
    if (json && typeof json === "object" && "exception" in json && json.exception) {
      if (json.errorcode === "invalidtoken" || json.errorcode === "accessexception") throw new ProviderAuthError("The LMS rejected the token. Generate a new one and reconnect.");
      throw new ProviderUnavailableError(`LMS error: ${json.errorcode ?? "unknown"}`);
    }
    return json;
  }

  private async uid(): Promise<number> {
    if (this.userId == null) {
      const info = await this.call<{ userid: number; fullname?: string }>("core_webservice_get_site_info");
      this.userId = info.userid;
      this.fullName = info.fullname ? decodeEntities(info.fullname) : null;
    }
    return this.userId;
  }

  async accountName(): Promise<string | null> {
    await this.uid();
    return this.fullName;
  }

  async listCourses(): Promise<LmsCourse[]> {
    const courses = await this.call<{ id: number; shortname: string; fullname: string }[]>("core_enrol_get_users_courses", { userid: await this.uid() });
    return courses.map((c) => ({ externalId: String(c.id), code: decodeEntities(c.shortname), name: decodeEntities(c.fullname), url: `${this.baseUrl}/course/view.php?id=${c.id}` }));
  }

  async listDeadlines(): Promise<LmsDeadline[]> {
    const now = Math.floor(Date.now() / 1000);
    const r = await this.call<{ events: { id: number; name: string; timestart: number; timeduration: number; course?: { id: number }; url?: string; modulename?: string; instance?: number }[] }>(
      "core_calendar_get_action_events_by_timesort",
      { timesortfrom: now - 7 * 86400, limitnum: 50 },
    );
    return r.events.map((e) => ({
      // An assignment's due event is the same item mod_assign_get_assignments returns: share its id.
      externalId: e.modulename === "assign" && e.instance ? `ws-assign-${e.instance}` : `ws-event-${e.id}`,
      title: decodeEntities(e.name),
      courseExternalId: e.course ? String(e.course.id) : undefined,
      startsAt: new Date(e.timestart * 1000),
      endsAt: new Date((e.timestart + (e.timeduration || 0)) * 1000),
      kind: e.modulename === "quiz" ? "QUIZ" : "DEADLINE",
      url: e.url,
    }));
  }

  async listAssignments(): Promise<LmsAssignment[]> {
    const r = await this.call<{ courses: { id: number; assignments: { id: number; cmid: number; name: string; duedate: number; grade: number }[] }[] }>("mod_assign_get_assignments");
    const pairs = r.courses.flatMap((c) => c.assignments.map((a) => ({ c, a })));
    // The per-assignment submission-status calls dominate sync time on this slow
    // host, so run them with bounded concurrency instead of one at a time.
    return mapLimit(pairs, 6, async ({ c, a }) => {
      let submissionStatus: LmsAssignment["submissionStatus"] = "UNKNOWN";
      let submittedAt: Date | null = null;
      let grade: number | null = null;
      try {
        const s = await this.call<{ lastattempt?: { submission?: { status: string; timemodified: number } }; feedback?: { grade?: { grade: string } } }>(
          "mod_assign_get_submission_status",
          { assignid: a.id },
        );
        const st = s.lastattempt?.submission?.status;
        if (st === "submitted") {
          submissionStatus = "SUBMITTED";
          submittedAt = new Date((s.lastattempt!.submission!.timemodified ?? 0) * 1000);
        } else if (st === "new" || st === "draft") submissionStatus = "NOT_SUBMITTED";
        const g = s.feedback?.grade?.grade;
        if (g != null && g !== "" && !Number.isNaN(Number(g))) {
          grade = Number(g);
          submissionStatus = "GRADED";
        }
      } catch (e) {
        if (e instanceof ProviderAuthError) throw e;
      }
      return {
        externalId: `ws-assign-${a.id}`,
        courseExternalId: String(c.id),
        title: decodeEntities(a.name),
        dueAt: a.duedate ? new Date(a.duedate * 1000) : null,
        url: `${this.baseUrl}/mod/assign/view.php?id=${a.cmid}`,
        maxMarks: a.grade > 0 ? a.grade : null,
        submissionStatus,
        submittedAt,
        grade,
      };
    });
  }

  async listGrades(courseExternalIds: string[]): Promise<LmsGradeItem[]> {
    // gradereport_user_get_grade_items requires a real course id — courseid:0 ("all
    // courses") makes Moodle throw invalidrecordunknown, so query each course and
    // skip any that refuses (some courses hide the grader report from students).
    const uid = await this.uid();
    const ids = courseExternalIds.map(Number).filter(Number.isFinite);
    const perCourse = await mapLimit(ids, 6, async (courseid) => {
      try {
        return await this.call<{ usergrades?: { courseid: number; gradeitems: { id: number; itemname: string | null; itemtype: string; graderaw: number | null; grademax: number; weightraw?: number | null }[] }[] }>(
          "gradereport_user_get_grade_items",
          { courseid, userid: uid },
        );
      } catch (e) {
        if (e instanceof ProviderAuthError) throw e;
        return { usergrades: [] };
      }
    });
    const out: LmsGradeItem[] = [];
    for (const r of perCourse) {
      for (const ug of r.usergrades ?? []) {
        for (const gi of ug.gradeitems) {
          if (gi.itemtype === "course" || !gi.itemname || !(gi.grademax > 0)) continue;
          out.push({
            externalId: `ws-grade-${gi.id}`,
            courseExternalId: String(ug.courseid),
            title: decodeEntities(gi.itemname),
            obtained: gi.graderaw,
            max: gi.grademax,
            weightPct: gi.weightraw != null ? Math.round(gi.weightraw * 10000) / 100 : null,
          });
        }
      }
    }
    return out;
  }
}

/** Persist LMS data idempotently using (userId, source=LMS, externalId). */
export async function importLmsData(userId: string, provider: LmsProvider): Promise<SyncCounts> {
  let created = 0;
  let updated = 0;
  const now = new Date();
  const courseIds = new Map<string, string>();
  // Each section is independent: a failure in one (e.g. a Moodle function a
  // course disables) becomes a warning (PARTIAL sync) instead of discarding the
  // data that did load. Courses must succeed, since everything maps onto them.
  const warnings: string[] = [];
  const note = (what: string, e: unknown) => {
    if (e instanceof ProviderAuthError) throw e;
    warnings.push(`${what} could not be synced: ${e instanceof Error ? e.message : "unknown error"}`);
  };

  // An LMS course that Qalam also lists ("CS-110-F'26 DE 2K26-BSCS-16" next to
  // Qalam's "CS-110") is the same course: its LMS items go onto the Qalam one.
  // LMS pages with no course code ("E Voting for Batch Reps") aren't courses
  // once Qalam has given the real list, so they and their items are left out.
  const others = await db.course.findMany({ where: { userId, source: { not: "LMS" }, archived: false }, select: { id: true, code: true, name: true, url: true } });
  const byCode = new Map<string, (typeof others)[number]>();
  for (const o of others) {
    const k = courseCodeKey(o.code, o.name);
    if (k && !byCode.has(k)) byCode.set(k, o);
  }
  const notCourses = new Set<string>();
  for (const c of await provider.listCourses()) {
    const existing = await db.course.findUnique({ where: { userId_source_externalId: { userId, source: "LMS", externalId: c.externalId } } });
    const key = courseCodeKey(c.code, c.name);
    const target = key ? byCode.get(key) : undefined;
    if (target) {
      courseIds.set(c.externalId, target.id);
      if (!target.url && c.url) await db.course.update({ where: { id: target.id }, data: { url: c.url } });
      if (existing) await mergeCourseInto(userId, existing, target.id);
      updated++;
      continue;
    }
    if (!key && byCode.size > 0) {
      notCourses.add(c.externalId);
      if (existing && !existing.archived) await db.course.update({ where: { id: existing.id }, data: { archived: true } });
      continue;
    }
    const row = await db.course.upsert({
      where: { userId_source_externalId: { userId, source: "LMS", externalId: c.externalId } },
      create: { userId, source: "LMS", externalId: c.externalId, name: c.name, code: c.code ?? null, url: c.url ?? null, syncedAt: now },
      // Keep any name the student edited; refresh provider-owned fields.
      update: { code: c.code ?? null, url: c.url ?? null, syncedAt: now },
    });
    courseIds.set(c.externalId, row.id);
    if (existing) updated++;
    else created++;
  }

  const assignmentIds = new Set<string>();
  try {
  const assignments = provider.listAssignments ? await provider.listAssignments() : [];
  for (const a of assignments) assignmentIds.add(a.externalId);
  for (const a of assignments) {
    if (notCourses.has(a.courseExternalId)) continue;
    const data = {
      title: a.title,
      courseId: courseIds.get(a.courseExternalId) ?? null,
      dueAt: a.dueAt,
      ...(a.opensAt !== undefined ? { opensAt: a.opensAt } : {}),
      url: a.url ?? null,
      maxMarks: a.maxMarks ?? null,
      universityStatus: a.submissionStatus ?? "UNKNOWN",
      obtainedMarks: a.grade ?? null,
      section: a.section !== undefined ? a.section : sectionLetters(a.title).join(",") || null,
      syncedAt: now,
    };
    const r = await db.assignment.upsert({
      where: { userId_source_externalId: { userId, source: "LMS", externalId: a.externalId } },
      create: { userId, source: "LMS", externalId: a.externalId, ...data },
      update: data,
    });
    if (r.createdAt.getTime() === r.updatedAt.getTime()) created++;
    else updated++;
    if (a.submissionStatus === "SUBMITTED" || a.submissionStatus === "GRADED") {
      await db.submission.upsert({
        where: { userId_source_externalId: { userId, source: "LMS", externalId: `sub-${a.externalId}` } },
        create: { userId, assignmentId: r.id, source: "LMS", externalId: `sub-${a.externalId}`, status: a.submissionStatus, submittedAt: a.submittedAt ?? null, grade: a.grade ?? null, syncedAt: now },
        update: { status: a.submissionStatus, submittedAt: a.submittedAt ?? null, grade: a.grade ?? null, syncedAt: now },
      });
    }
  }
  } catch (e) {
    note("Assignments", e);
  }

  try {
  for (const d of await provider.listDeadlines()) {
    if (d.courseExternalId && notCourses.has(d.courseExternalId)) continue;
    const courseId = d.courseExternalId ? (courseIds.get(d.courseExternalId) ?? null) : null;
    if (d.kind === "DEADLINE" && !assignmentIds.has(d.externalId)) {
      // A calendar deadline says nothing about submission, so university status stays UNKNOWN.
      const title = d.title.replace(/\s+is due$/i, "").replace(/\s+closes$/i, "");
      const data = { title, courseId, dueAt: d.startsAt, url: d.url ?? null, description: d.description ?? null, section: sectionLetters(title).join(",") || null, syncedAt: now };
      const existing = await db.assignment.findUnique({ where: { userId_source_externalId: { userId, source: "LMS", externalId: d.externalId } }, select: { id: true } });
      await db.assignment.upsert({
        where: { userId_source_externalId: { userId, source: "LMS", externalId: d.externalId } },
        create: { userId, source: "LMS", externalId: d.externalId, ...data },
        update: data,
      });
      if (existing) updated++;
      else created++;
    } else {
      const data = {
        title: d.title,
        courseId,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        kind: d.kind === "CLASS" ? ("CLASS" as const) : d.kind === "QUIZ" ? ("QUIZ" as const) : d.kind === "EXAM" ? ("EXAM" as const) : d.kind === "DEADLINE" ? ("DEADLINE" as const) : ("OTHER" as const),
        description: d.description ?? null,
        url: d.url ?? null,
        readOnly: true,
        syncStatus: "SYNCED" as const,
        syncedAt: now,
      };
      const existing = await db.calendarEvent.findUnique({ where: { userId_source_externalId: { userId, source: "LMS", externalId: d.externalId } }, select: { id: true } });
      await db.calendarEvent.upsert({
        where: { userId_source_externalId: { userId, source: "LMS", externalId: d.externalId } },
        create: { userId, source: "LMS", externalId: d.externalId, ...data },
        update: data,
      });
      if (existing) updated++;
      else created++;
    }
  }
  } catch (e) {
    note("Deadlines", e);
  }

  // Marks come only from Qalam (the student's rule): LMS grade items are never
  // stored, and any an older version stored are removed.
  await db.assessment.deleteMany({ where: { userId, source: "LMS" } });
  return { created, updated, warnings: warnings.length ? warnings : undefined };
}

/**
 * Moves everything filed under a duplicate LMS course onto the course it
 * duplicates, then removes the empty LMS course. LMS marks are dropped: marks
 * come only from Qalam.
 */
async function mergeCourseInto(userId: string, from: { id: string; targetPct: number | null; color: string | null }, toId: string) {
  const where = { userId, courseId: from.id };
  const data = { courseId: toId };
  await db.$transaction([
    db.assessment.deleteMany({ where: { ...where, source: "LMS" } }),
    db.assessment.updateMany({ where, data }),
    db.assignment.updateMany({ where, data }),
    db.calendarEvent.updateMany({ where, data }),
    db.grade.updateMany({ where, data }),
    db.timetableEntry.updateMany({ where, data }),
    db.classSession.updateMany({ where, data }),
    db.attendanceRecord.updateMany({ where, data }),
    db.task.updateMany({ where, data }),
    db.note.updateMany({ where, data }),
    db.notice.updateMany({ where, data }),
    db.activityEvent.updateMany({ where, data }),
    db.focusSession.updateMany({ where, data }),
    db.courseWeightage.updateMany({ where, data }),
    db.course.updateMany({ where: { id: toId, userId, targetPct: null }, data: { targetPct: from.targetPct } }),
    db.course.updateMany({ where: { id: toId, userId, color: null }, data: { color: from.color } }),
    db.course.delete({ where: { id: from.id } }),
  ]);
}

/**
 * Folds LMS courses that duplicate a Qalam (or other) course into it, and hides
 * LMS pages that aren't courses. Qalam runs this after its own sync, so the
 * duplicates go even when the LMS doesn't sync again for a while.
 */
export async function foldLmsDuplicates(userId: string): Promise<number> {
  const [lms, others] = await Promise.all([
    db.course.findMany({ where: { userId, source: "LMS", archived: false }, select: { id: true, code: true, name: true, url: true, targetPct: true, color: true } }),
    db.course.findMany({ where: { userId, source: { not: "LMS" }, archived: false }, select: { id: true, code: true, name: true, url: true } }),
  ]);
  const byCode = new Map<string, (typeof others)[number]>();
  for (const o of others) {
    const k = courseCodeKey(o.code, o.name);
    if (k && !byCode.has(k)) byCode.set(k, o);
  }
  // Marks come only from Qalam.
  let changed = (await db.assessment.deleteMany({ where: { userId, source: "LMS" } })).count;
  if (byCode.size === 0) return changed;
  for (const c of lms) {
    const key = courseCodeKey(c.code, c.name);
    const target = key ? byCode.get(key) : undefined;
    if (target) {
      if (!target.url && c.url) await db.course.update({ where: { id: target.id }, data: { url: c.url } });
      await mergeCourseInto(userId, c, target.id);
      changed++;
    } else if (!key) {
      await db.course.update({ where: { id: c.id }, data: { archived: true } });
      changed++;
    }
  }
  return changed;
}

/** Set up through the browser extension only: the extension sends the data, the server fetches nothing. */
export function extensionOnly(connection: Pick<IntegrationConnection, "provider" | "config">): boolean {
  return connection.provider === "lms" && (connection.config as { method?: string } | null)?.method === "extension";
}

export const EXTENSION_SYNC_HINT = "The Orbit browser extension syncs the LMS whenever you have it open. To sync now, open the LMS and click Sync now in the extension.";

export async function lmsProviderFor(connection: IntegrationConnection): Promise<LmsProvider> {
  const token = await getCredential(connection.id, "api_token");
  if (token) return new MoodleWebServiceProvider(lmsBaseUrl(), token.value);
  const feed = await getCredential(connection.id, "ical_url");
  if (feed) return new MoodleCalendarFeedProvider(() => fetchAllowedText(feed.value, lmsAllowedHosts()));
  throw new ProviderAuthError("No LMS credentials are stored. Add your calendar export link again.");
}

export async function syncLms(connection: IntegrationConnection): Promise<SyncCounts> {
  if (extensionOnly(connection)) throw new ProviderConfigError(EXTENSION_SYNC_HINT);
  const provider = await lmsProviderFor(connection);
  const counts = await importLmsData(connection.userId, provider);
  const name = await provider.accountName?.().catch(() => null);
  if (name) await applyUniversityName(connection.userId, name);
  return counts;
}
