import "server-only";
import { db } from "@/server/db";
import { dayBounds } from "@/domain/time";
import { streak } from "@/domain/alerts";

/** Streak from finished tasks and completed focus sessions, plus today's progress. */
export async function progressFor(userId: string, tz: string, now = new Date()) {
  const since = new Date(now.getTime() - 400 * 86400_000);
  const today = dayBounds(now, tz);
  const [doneTasks, sessions, dueToday, doneToday] = await Promise.all([
    db.task.findMany({ where: { userId, status: "DONE", completedAt: { gte: since } }, select: { completedAt: true } }),
    db.focusSession.findMany({ where: { userId, startedAt: { gte: since } }, select: { startedAt: true, focusedMin: true, completed: true } }),
    db.task.count({ where: { userId, dueAt: { gte: today.start, lt: today.end } } }),
    db.task.count({ where: { userId, status: "DONE", dueAt: { gte: today.start, lt: today.end } } }),
  ]);
  const s = streak([...doneTasks.map((t) => t.completedAt!), ...sessions.filter((x) => x.completed).map((x) => x.startedAt)], now, tz);
  const focusToday = sessions.filter((x) => x.startedAt >= today.start && x.startedAt < today.end).reduce((n, x) => n + x.focusedMin, 0);
  const focusWeek = sessions.filter((x) => x.startedAt.getTime() > now.getTime() - 7 * 86400_000).reduce((n, x) => n + x.focusedMin, 0);
  return { streak: s, dueToday, doneToday, focusToday, focusWeek };
}
