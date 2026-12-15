import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { parseIcs, type ParsedEvent } from "@/domain/ics";
import { importLmsData, lmsAllowedHosts, type LmsAssignment, type LmsCourse, type LmsDeadline, type LmsGradeItem, type LmsProvider } from "./lms";
import type { SyncCounts } from "../sync";
import { courseKey, parseQalamSection, sectionForCourse, sectionVerdict } from "@/domain/lms-section";
import { MATERIAL_MODS, materialDrafts } from "@/domain/lms-material";
import { summarize } from "@/domain/activity";
import { sendPush } from "@/server/notify/channels";

/**
 * Data the Orbit browser extension read from the LMS pages the student can see
 * while signed in (grades overview, each course's assignment list and grade
 * report, assignment pages, and the student's own calendar export). Nothing in
 * it is fetched by the server: the extension sends it, Orbit validates and
 * imports it with the same rules as every other LMS sync.
 */
const id = z.string().regex(/^\d{1,12}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const isoDate = z.string().datetime({ offset: true }).nullable().optional();

export const extensionPayloadSchema = z.object({
  version: z.literal(1),
  lmsHost: z.string().toLowerCase(),
  courses: z.array(z.object({ id, code: z.string().trim().max(100).optional(), name: text(300) })).max(80),
  assignments: z
    .array(
      z.object({
        cmid: id,
        courseId: id,
        title: text(300),
        dueAt: isoDate,
        opensAt: isoDate,
        status: z.enum(["NOT_SUBMITTED", "SUBMITTED", "GRADED", "UNKNOWN"]).default("UNKNOWN"),
        submittedAt: isoDate,
        grade: z.number().finite().nullable().optional(),
        maxMarks: z.number().finite().positive().nullable().optional(),
        /** The course page's restriction for this activity, e.g. "Not available unless: You belong to BSCS-14C". */
        restriction: z.string().trim().max(500).nullable().optional(),
        unavailable: z.boolean().optional(),
      }),
    )
    .max(600),
  grades: z
    .array(z.object({ itemId: z.string().regex(/^[\w-]{1,40}$/), courseId: id, title: text(300), obtained: z.number().finite().nullable(), max: z.number().finite().positive(), weightPct: z.number().finite().min(0).max(100).nullable() }))
    .max(2000),
  /** Items on the course pages (files, folders, links…), for "new material" alerts. */
  materials: z
    .array(
      z.object({
        cmid: id,
        courseId: id,
        name: text(300),
        modname: z.string().regex(/^[a-z0-9_]{1,30}$/),
        section: z.string().trim().max(200).nullable().optional(),
        sectionNum: z.number().int().min(0).max(500).nullable().optional(),
        fileType: z.string().regex(/^[a-z0-9]{1,10}$/i).nullable().optional(),
      }),
    )
    .max(5000)
    .default([]),
  /** The student's own calendar export (.ics), downloaded by the extension in their session. */
  ics: z.string().max(2_000_000).optional(),
});

export type ExtensionPayload = z.infer<typeof extensionPayloadSchema>;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Looser: ignores punctuation and dashes ("Assignment #2 – FCP" = "assignment 2 fcp"). */
const loose = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const dueTitle = (s: string) => s.replace(/\s+is due$/i, "").replace(/\s+(closes|is due soon)$/i, "");

export class ExtensionLmsProvider implements LmsProvider {
  private readonly events: ParsedEvent[];
  private readonly baseUrl: string;
  /** Course shortname (ICS category) → course externalId. */
  private readonly byCode = new Map<string, string>();
  /** ICS uids of "… is due" events that are the same item as an assignment the pages listed. */
  readonly mergedEventUids = new Set<string>();
  private readonly dueFromCalendar = new Map<string, Date>();

  /** Activities (assignment cmids and calendar uids) left out because they are for another section. */
  readonly otherSection = { cmids: new Set<string>(), eventUids: new Set<string>() };
  private readonly sections = new Map<string, string>();

  constructor(
    private readonly p: ExtensionPayload,
    /** LMS course id → the externalId Orbit already uses for that course (e.g. from an earlier calendar-link sync). */
    private readonly courseKey: (courseId: string) => string = (c) => c,
    /** The student's section for an LMS course (by course id, or by shortname for calendar-only courses). */
    mySection: (course: { id?: string; code?: string }) => string | null = () => null,
  ) {
    this.baseUrl = `https://${p.lmsHost}`;
    let events: ParsedEvent[] = [];
    if (p.ics?.includes("BEGIN:VCALENDAR")) {
      try {
        events = parseIcs(p.ics);
      } catch {
        events = [];
      }
    }
    for (const c of p.courses) if (c.code) this.byCode.set(norm(c.code), courseKey(c.id));
    const courseById = new Map(p.courses.map((c) => [c.id, c]));
    // Keep only what is for the student's section (see sectionVerdict).
    for (const a of p.assignments) {
      const c = courseById.get(a.courseId);
      const v = sectionVerdict(a, mySection({ id: a.courseId, code: c?.code }));
      if (!v.forMe) this.otherSection.cmids.add(a.cmid);
      else if (v.sections.length) this.sections.set(a.cmid, v.sections.join(","));
    }
    this.events = events.filter((e) => {
      const cat = e.categories[0];
      const c = cat ? p.courses.find((x) => x.code && norm(x.code) === norm(cat)) : undefined;
      const v = sectionVerdict({ title: e.title }, mySection(c ? { id: c.id, code: c.code } : { code: cat }));
      if (!v.forMe) this.otherSection.eventUids.add(e.uid);
      return v.forMe;
    });
    // Match each calendar "X is due" to the assignment named X in the same course,
    // so one item isn't shown twice and the exact due time comes from the calendar.
    // Matched by name in the same course, else by the same due time in that course
    // (within 2 minutes), else by a name only one assignment has.
    const assignmentsByKey = new Map(p.assignments.map((a) => [`${courseKey(a.courseId)}|${loose(a.title)}`, a]));
    const byName = new Map<string, (typeof p.assignments)[number][]>();
    for (const a of p.assignments) byName.set(loose(a.title), [...(byName.get(loose(a.title)) ?? []), a]);
    for (const e of this.events) {
      if (e.kind !== "DEADLINE") continue;
      const course = this.courseOf(e);
      const name = loose(dueTitle(e.title));
      let a = course ? assignmentsByKey.get(`${course}|${name}`) : undefined;
      if (!a && course) {
        const sameTime = p.assignments.filter((x) => courseKey(x.courseId) === course && x.dueAt && Math.abs(Date.parse(x.dueAt) - e.startsAt.getTime()) <= 120_000);
        if (sameTime.length === 1) a = sameTime[0];
      }
      if (!a && byName.get(name)?.length === 1) a = byName.get(name)![0];
      if (!a) continue;
      this.mergedEventUids.add(e.uid);
      this.dueFromCalendar.set(a.cmid, e.startsAt);
    }
  }

  private courseOf(e: ParsedEvent): string | undefined {
    const cat = e.categories[0];
    return cat ? (this.byCode.get(norm(cat)) ?? cat) : undefined;
  }

  async listCourses(): Promise<LmsCourse[]> {
    const out = new Map<string, LmsCourse>();
    for (const c of this.p.courses) {
      out.set(this.courseKey(c.id), { externalId: this.courseKey(c.id), code: c.code || undefined, name: c.name, url: `${this.baseUrl}/course/view.php?id=${c.id}` });
    }
    // Calendar categories for courses the pages didn't list (keyed by shortname, like a calendar-link sync).
    for (const e of this.events) {
      const key = this.courseOf(e);
      if (key && !out.has(key)) out.set(key, { externalId: key, code: key, name: key });
    }
    return [...out.values()];
  }

  async listAssignments(): Promise<LmsAssignment[]> {
    return this.p.assignments.filter((a) => !this.otherSection.cmids.has(a.cmid)).map((a) => ({
      externalId: `web-assign-${a.cmid}`,
      courseExternalId: this.courseKey(a.courseId),
      title: a.title,
      dueAt: this.dueFromCalendar.get(a.cmid) ?? (a.dueAt ? new Date(a.dueAt) : null),
      opensAt: a.opensAt ? new Date(a.opensAt) : null,
      url: `${this.baseUrl}/mod/assign/view.php?id=${a.cmid}`,
      maxMarks: a.maxMarks ?? null,
      submissionStatus: a.grade != null ? "GRADED" : a.status,
      submittedAt: a.submittedAt ? new Date(a.submittedAt) : null,
      grade: a.grade ?? null,
      section: this.sections.get(a.cmid) ?? null,
    }));
  }

  async listDeadlines(): Promise<LmsDeadline[]> {
    return this.events
      .filter((e) => !this.mergedEventUids.has(e.uid))
      .map((e) => ({ externalId: e.uid, title: e.title, courseExternalId: this.courseOf(e), startsAt: e.startsAt, endsAt: e.endsAt, kind: e.kind, description: e.description, url: e.url }));
  }

  async listGrades(): Promise<LmsGradeItem[]> {
    return this.p.grades.map((g) => ({ externalId: `web-grade-${g.courseId}-${g.itemId}`, courseExternalId: this.courseKey(g.courseId), title: g.title, obtained: g.obtained, max: g.max, weightPct: g.weightPct }));
  }
}

export function lmsHostAllowed(host: string): boolean {
  return lmsAllowedHosts().includes(host.toLowerCase());
}

/**
 * Imports an extension payload for one user. Courses Orbit already knows by
 * shortname (from an earlier calendar-link sync) keep that key, so nothing is
 * duplicated when a student moves from the link to the extension.
 */
export async function importExtensionPayload(userId: string, p: ExtensionPayload): Promise<SyncCounts> {
  const codes = p.courses.map((c) => c.code).filter((c): c is string => Boolean(c));
  const known = codes.length
    ? await db.course.findMany({ where: { userId, source: "LMS", externalId: { in: codes } }, select: { externalId: true } })
    : [];
  const knownCodes = new Set(known.map((k) => k.externalId).filter((k): k is string => Boolean(k)));
  const keyById = new Map(p.courses.map((c) => [c.id, c.code && knownCodes.has(c.code) ? c.code : c.id]));
  const [prefs, classes] = await Promise.all([
    db.userPreference.findUnique({ where: { userId }, select: { lmsSection: true } }),
    db.timetableEntry.findMany({ where: { userId, source: "QALAM", section: { not: null } }, select: { section: true } }),
  ]);
  const qalam = classes.map((c) => parseQalamSection(c.section));
  const courseNames = new Map(p.courses.map((c) => [c.id, c]));
  const mySection = (c: { id?: string; code?: string }) => {
    const course = c.id ? courseNames.get(c.id) : undefined;
    return sectionForCourse({ code: course?.code ?? c.code, name: course?.name }, qalam, prefs?.lmsSection);
  };
  const provider = new ExtensionLmsProvider(p, (c) => keyById.get(c) ?? c, mySection);
  const counts = await importLmsData(userId, provider);
  // Other sections' activities imported before (or before the section was known) go away.
  const otherIds = [...[...provider.otherSection.cmids].map((c) => `web-assign-${c}`), ...provider.otherSection.eventUids];
  if (otherIds.length) {
    await db.assignment.deleteMany({ where: { userId, source: "LMS", externalId: { in: otherIds } } });
    await db.calendarEvent.deleteMany({ where: { userId, source: "LMS", externalId: { in: [...provider.otherSection.eventUids] } } });
  }
  counts.otherSections = provider.otherSection.cmids.size + provider.otherSection.eventUids.size;
  await recordNewMaterial(userId, p, mySection);
  // A calendar-link sync stored "X is due" under the event's uid; that item now
  // lives under the assignment the pages showed, so drop the old copy.
  if (provider.mergedEventUids.size) {
    await db.assignment.deleteMany({ where: { userId, source: "LMS", externalId: { in: [...provider.mergedEventUids] } } });
  }
  return counts;
}

/**
 * Remembers every course-page item and turns ones not seen before into "What's new"
 * events (and one push). The first time a course is seen only sets its baseline.
 * Items named for another section are skipped like other sections' submissions.
 */
export async function recordNewMaterial(userId: string, p: ExtensionPayload, mySection: (c: { id?: string; code?: string }) => string | null): Promise<number> {
  const items = p.materials.filter((m) => MATERIAL_MODS.has(m.modname) && sectionVerdict({ title: m.name }, mySection({ id: m.courseId })).forMe);
  if (!items.length) return 0;
  const known = await db.lmsMaterial.findMany({ where: { userId, lmsCourseId: { in: [...new Set(items.map((m) => m.courseId))] } }, select: { cmid: true, lmsCourseId: true } });
  const seen = new Set(known.map((k) => k.cmid));
  const baselined = new Set(known.map((k) => k.lmsCourseId));
  const fresh = items.filter((m) => !seen.has(m.cmid));
  if (!fresh.length) return 0;
  await db.lmsMaterial.createMany({
    data: fresh.map((m) => ({ userId, lmsCourseId: m.courseId, cmid: m.cmid, name: m.name, modname: m.modname, section: m.section ?? null })),
    skipDuplicates: true,
  });
  const newOnes = fresh.filter((m) => baselined.has(m.courseId));
  if (!newOnes.length) return 0;
  // Course labels as the student sees them (the Qalam course once merged).
  const courses = await db.course.findMany({ where: { userId, OR: [{ source: "LMS", externalId: { in: newOnes.map((m) => m.courseId) } }, { source: "QALAM" }] }, select: { id: true, code: true, name: true, source: true, externalId: true } });
  const lmsById = new Map(p.courses.map((c) => [c.id, c]));
  const courseFor = (lmsCourseId: string) => {
    const own = courses.find((c) => c.source === "LMS" && c.externalId === lmsCourseId);
    const lms = lmsById.get(lmsCourseId);
    const hay = courseKey(`${lms?.code ?? ""} ${lms?.name ?? ""}`);
    const qalam = courses.find((c) => c.source === "QALAM" && c.code && courseKey(c.code).length >= 4 && hay.includes(courseKey(c.code)));
    const c = qalam ?? own;
    return { id: c?.id ?? null, label: c?.code ?? lms?.code ?? lms?.name ?? null };
  };
  const drafts = materialDrafts(newOnes.map((m) => ({ ...m, lmsCourseId: m.courseId })), courseFor, `https://${p.lmsHost}`);
  if (!drafts.length) return 0;
  await db.activityEvent.createMany({ data: drafts.map((d) => ({ userId, ...d })) });
  const s = summarize(drafts);
  if (s) {
    try {
      const r = await sendPush(userId, { title: s.title, body: s.body, url: "/dashboard" });
      if (r.delivered > 0) await db.activityEvent.updateMany({ where: { userId, notifiedAt: null, kind: "NEW_MATERIAL" }, data: { notifiedAt: new Date() } });
    } catch {
      // A failed push leaves the events in the feed.
    }
  }
  return drafts.length;
}
