import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { parseIcs, type ParsedEvent } from "@/domain/ics";
import { importLmsData, lmsAllowedHosts, type LmsAssignment, type LmsCourse, type LmsDeadline, type LmsGradeItem, type LmsProvider } from "./lms";
import type { SyncCounts } from "../sync";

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
        status: z.enum(["NOT_SUBMITTED", "SUBMITTED", "GRADED", "UNKNOWN"]).default("UNKNOWN"),
        submittedAt: isoDate,
        grade: z.number().finite().nullable().optional(),
        maxMarks: z.number().finite().positive().nullable().optional(),
      }),
    )
    .max(600),
  grades: z
    .array(z.object({ itemId: z.string().regex(/^[\w-]{1,40}$/), courseId: id, title: text(300), obtained: z.number().finite().nullable(), max: z.number().finite().positive(), weightPct: z.number().finite().min(0).max(100).nullable() }))
    .max(2000),
  /** The student's own calendar export (.ics), downloaded by the extension in their session. */
  ics: z.string().max(2_000_000).optional(),
});

export type ExtensionPayload = z.infer<typeof extensionPayloadSchema>;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const dueTitle = (s: string) => s.replace(/\s+is due$/i, "").replace(/\s+(closes|is due soon)$/i, "");

export class ExtensionLmsProvider implements LmsProvider {
  private readonly events: ParsedEvent[];
  private readonly baseUrl: string;
  /** Course shortname (ICS category) → course externalId. */
  private readonly byCode = new Map<string, string>();
  /** ICS uids of "… is due" events that are the same item as an assignment the pages listed. */
  readonly mergedEventUids = new Set<string>();
  private readonly dueFromCalendar = new Map<string, Date>();

  constructor(
    private readonly p: ExtensionPayload,
    /** LMS course id → the externalId Orbit already uses for that course (e.g. from an earlier calendar-link sync). */
    private readonly courseKey: (courseId: string) => string = (c) => c,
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
    this.events = events;
    for (const c of p.courses) if (c.code) this.byCode.set(norm(c.code), courseKey(c.id));
    // Match each calendar "X is due" to the assignment named X in the same course,
    // so one item isn't shown twice and the exact due time comes from the calendar.
    const assignmentsByKey = new Map(p.assignments.map((a) => [`${courseKey(a.courseId)}|${norm(a.title)}`, a]));
    for (const e of events) {
      if (e.kind !== "DEADLINE") continue;
      const course = this.courseOf(e);
      const a = course ? assignmentsByKey.get(`${course}|${norm(dueTitle(e.title))}`) : undefined;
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
    return this.p.assignments.map((a) => ({
      externalId: `web-assign-${a.cmid}`,
      courseExternalId: this.courseKey(a.courseId),
      title: a.title,
      dueAt: this.dueFromCalendar.get(a.cmid) ?? (a.dueAt ? new Date(a.dueAt) : null),
      url: `${this.baseUrl}/mod/assign/view.php?id=${a.cmid}`,
      maxMarks: a.maxMarks ?? null,
      submissionStatus: a.grade != null ? "GRADED" : a.status,
      submittedAt: a.submittedAt ? new Date(a.submittedAt) : null,
      grade: a.grade ?? null,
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
  const provider = new ExtensionLmsProvider(p, (c) => keyById.get(c) ?? c);
  const counts = await importLmsData(userId, provider);
  // A calendar-link sync stored "X is due" under the event's uid; that item now
  // lives under the assignment the pages showed, so drop the old copy.
  if (provider.mergedEventUids.size) {
    await db.assignment.deleteMany({ where: { userId, source: "LMS", externalId: { in: [...provider.mergedEventUids] } } });
  }
  return counts;
}
