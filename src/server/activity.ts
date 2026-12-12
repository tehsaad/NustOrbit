import "server-only";
import { db } from "@/server/db";
import { log } from "@/server/log";
import { getPrefs } from "@/server/prefs";
import { sendPush } from "@/server/notify/channels";
import { diffSnapshots, NOTIFY_KINDS, summarize, type Snapshot, type Source } from "@/domain/activity";
import { courseLabel } from "@/lib/format";

/** Providers whose syncs feed "What's new". */
export const ACTIVITY_PROVIDERS: Record<string, Source> = { lms: "LMS", qalam: "QALAM" };

export async function takeSnapshot(userId: string, source: Source): Promise<Snapshot> {
  const [marks, assignments, grades, notices, sessions, invoices] = await Promise.all([
    db.assessment.findMany({ where: { userId, source }, include: { course: { select: { name: true, code: true } } } }),
    db.assignment.findMany({ where: { userId, source }, include: { course: { select: { name: true, code: true } } } }),
    db.grade.findMany({ where: { userId, source }, include: { course: { select: { name: true, code: true } } } }),
    db.notice.findMany({ where: { userId, source }, include: { course: { select: { name: true, code: true } } } }),
    db.classSession.findMany({ where: { userId, source, endsAt: { gt: new Date() } }, include: { course: { select: { name: true, code: true } } } }),
    db.invoice.findMany({ where: { userId, source } }),
  ]);
  const label = (c: { name: string; code: string | null } | null) => (c ? (c.code ?? courseLabel(c)) : null);
  return {
    marks: marks.map((m) => ({ key: `${source}:${m.externalId ?? m.id}`, source, courseId: m.courseId, course: label(m.course), title: m.title, obtained: m.obtainedMarks, max: m.maxMarks, weightPct: m.weightPct, classAverage: m.classAverage })),
    assignments: assignments.map((a) => ({ key: `${source}:${a.externalId ?? a.id}`, source, courseId: a.courseId, course: label(a.course), title: a.title, dueAt: a.dueAt, status: a.universityStatus, obtained: a.obtainedMarks, max: a.maxMarks })),
    grades: grades.map((g) => ({ key: `${source}:${g.externalId ?? g.id}`, source, courseId: g.courseId, course: label(g.course), term: g.term, letter: g.letter, points: g.gradePoints })),
    notices: notices.map((n) => ({ key: `${source}:${n.externalId}`, source, courseId: n.courseId, course: label(n.course), kind: n.kind, title: n.title })),
    sessions: sessions.map((x) => ({ key: `${source}:${x.externalId ?? x.id}`, source, courseId: x.courseId, course: label(x.course), status: x.status, startsAt: x.startsAt, endsAt: x.endsAt, room: x.room })),
    invoices: invoices.map((i) => ({ key: `${source}:${i.externalId}`, source, challanId: i.challanId, category: i.category, state: i.state, amount: i.amount, dueDate: i.dueDate })),
  };
}

/**
 * Stores the changes between two snapshots and notifies the student's devices.
 * Called only when the connection already had a successful sync (baseline).
 */
export async function recordActivity(userId: string, before: Snapshot, after: Snapshot): Promise<number> {
  const tz = (await getPrefs(userId)).timezone;
  const drafts = diffSnapshots(before, after, tz);
  if (drafts.length === 0) return 0;
  await db.activityEvent.createMany({ data: drafts.map((d) => ({ userId, ...d })) });
  const s = summarize(drafts);
  if (s) {
    try {
      const r = await sendPush(userId, { title: s.title, body: s.body, url: "/dashboard" });
      if (r.delivered > 0) await db.activityEvent.updateMany({ where: { userId, notifiedAt: null, kind: { in: [...NOTIFY_KINDS] } }, data: { notifiedAt: new Date() } });
    } catch (error) {
      log.warn("activity.push_failed", { error });
    }
  }
  return drafts.length;
}
