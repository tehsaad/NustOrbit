import "server-only";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { buildBell, DEADLINE_WINDOW_MS, EXAM_WINDOW_MS, type BellItem } from "@/domain/notifications";

const course = { select: { code: true, name: true } } as const;

export async function bellFor(userId: string, now = new Date()): Promise<{ tz: string; items: BellItem[] }> {
  const [prefs, events, deadlines, exams] = await Promise.all([
    getPrefs(userId),
    db.activityEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 25 }),
    db.assignment.findMany({
      where: { userId, universityStatus: { notIn: ["SUBMITTED", "GRADED"] }, personalStatus: { not: "DONE" }, dueAt: { gt: now, lte: new Date(now.getTime() + DEADLINE_WINDOW_MS) } },
      include: { course },
      orderBy: { dueAt: "asc" },
      take: 10,
    }),
    db.calendarEvent.findMany({
      where: { userId, kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gt: now, lte: new Date(now.getTime() + EXAM_WINDOW_MS) } },
      include: { course },
      orderBy: { startsAt: "asc" },
      take: 10,
    }),
  ]);
  return {
    tz: prefs.timezone,
    items: buildBell({ events, deadlines: deadlines.map((d) => ({ ...d, dueAt: d.dueAt! })), exams }, now),
  };
}
