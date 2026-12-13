import "server-only";
import { db } from "@/server/db";
import { getAttendancePolicy, getPrefs } from "@/server/prefs";
import { summarizeAttendance } from "@/domain/attendance";
import { courseLabel } from "@/lib/format";
import { loadGpa } from "./gpa";

/**
 * A compact copy of the student's last synced data, saved on their own device
 * so Orbit's offline page can show it when there is no connection or Orbit
 * can't be reached. Only what the offline page shows: no notes, tasks, emails
 * or tokens. Times are ISO strings; the page formats them in `tz`.
 */
export type OfflineSnapshot = {
  v: 1;
  generatedAt: string;
  tz: string;
  name: string;
  sources: { provider: string; status: string; lastSuccessAt: string | null }[];
  timetable: { day: number; start: string; end: string; title: string; room: string | null; kind: string }[];
  attendance: { course: string; attended: number; total: number; pct: number | null; thresholdPct: number | null }[];
  marks: { course: string; items: { title: string; category: string; obtained: number | null; max: number; average: number | null; heldAt: string | null }[] }[];
  assignments: { title: string; course: string | null; dueAt: string | null; status: string }[];
  exams: { title: string; course: string | null; startsAt: string; allDay?: boolean; kind: string }[];
  gpa: { cgpa: number | null; credits: number; terms: { term: string; sgpa: number | null }[] };
};

export const OFFLINE_SOURCES = ["qalam", "lms"];

export async function buildOfflineSnapshot(userId: string, now = new Date()): Promise<OfflineSnapshot> {
  const [user, prefs, policy, connections, slots, courses, assignments, exams, gpa] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
    getPrefs(userId),
    getAttendancePolicy(userId),
    db.integrationConnection.findMany({ where: { userId, provider: { in: OFFLINE_SOURCES } }, select: { provider: true, status: true, lastSuccessAt: true } }),
    db.timetableEntry.findMany({
      where: { userId, OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      take: 120,
    }),
    db.course.findMany({
      where: { userId, archived: false },
      include: {
        attendance: { select: { status: true, sessions: true } },
        assessments: { orderBy: [{ heldAt: "desc" }, { updatedAt: "desc" }], take: 40 },
      },
      orderBy: [{ code: "asc" }, { name: "asc" }],
    }),
    db.assignment.findMany({
      where: {
        userId,
        suggested: false,
        OR: [{ dueAt: { gte: new Date(now.getTime() - 14 * 86400_000) } }, { dueAt: null, universityStatus: { notIn: ["SUBMITTED", "GRADED"] } }],
      },
      include: { course: { select: { name: true, code: true } } },
      orderBy: { dueAt: "asc" },
      take: 60,
    }),
    db.calendarEvent.findMany({
      where: { userId, suggested: false, kind: { in: ["EXAM", "QUIZ"] }, startsAt: { gte: now, lte: new Date(now.getTime() + 60 * 86400_000) } },
      include: { course: { select: { name: true, code: true } } },
      orderBy: { startsAt: "asc" },
      take: 20,
    }),
    loadGpa(userId),
  ]);

  const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
  return {
    v: 1,
    generatedAt: now.toISOString(),
    tz: prefs.timezone,
    name: user.name.split(/\s+/)[0] ?? "",
    sources: connections.map((c) => ({ provider: c.provider, status: c.status, lastSuccessAt: iso(c.lastSuccessAt) })),
    timetable: slots.map((s) => ({ day: s.dayOfWeek, start: s.startTime, end: s.endTime, title: s.title, room: s.room, kind: s.kind })),
    attendance: courses
      .filter((c) => c.attendance.length > 0)
      .map((c) => {
        const s = summarizeAttendance(c.attendance, policy);
        return { course: courseLabel(c), attended: s.attended, total: s.total, pct: s.pct, thresholdPct: c.attendanceThresholdPct ?? policy.thresholdPct };
      }),
    marks: courses
      .filter((c) => c.assessments.length > 0)
      .map((c) => ({
        course: courseLabel(c),
        items: c.assessments.map((a) => ({
          title: a.title,
          category: a.categoryName ?? a.category,
          obtained: a.obtainedMarks,
          max: a.maxMarks,
          average: a.classAverage,
          heldAt: iso(a.heldAt),
        })),
      })),
    assignments: assignments.map((a) => ({
      title: a.title,
      course: a.course ? courseLabel(a.course) : null,
      dueAt: iso(a.dueAt),
      status: a.universityStatus,
    })),
    exams: exams.map((e) => ({ title: e.title, course: e.course ? courseLabel(e.course) : null, startsAt: e.startsAt.toISOString(), allDay: e.allDay, kind: e.kind })),
    gpa: {
      cgpa: gpa.summary.cgpa,
      credits: gpa.summary.cgpaCredits,
      terms: gpa.summary.terms.map((t) => ({ term: t.term, sgpa: t.sgpa })),
    },
  };
}
