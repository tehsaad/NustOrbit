import "server-only";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { nextOccurrence, type Recurrence } from "@/domain/reminders";
import { classOccurrences } from "./schedule";

export type NativeNotification = {
  /** Stable key so the app can replace instead of duplicating. */
  key: string;
  kind: "reminder" | "deadline" | "exam" | "class" | "update";
  title: string;
  body: string;
  /** When the phone should show the notification (ISO, UTC). */
  at: string;
  /** In-app path opened when the notification is tapped. */
  url: string;
};

const CLASS_LEAD_MIN = 10;

/**
 * Upcoming items for the Android app to schedule as local notifications.
 * The app replaces its whole schedule with this list each time it syncs, so
 * edits and deletions in Orbit are reflected on the phone.
 */
export async function nativeSchedule(userId: string, now = new Date(), days = 14): Promise<NativeNotification[]> {
  const prefs = await getPrefs(userId);
  const lead = prefs.defaultReminderMinutes * 60_000;
  const horizon = new Date(now.getTime() + days * 86400_000);
  const [assignments, events, reminders, classes] = await Promise.all([
    db.assignment.findMany({
      where: { userId, dueAt: { gt: now, lte: new Date(horizon.getTime() + lead) }, universityStatus: { notIn: ["SUBMITTED", "GRADED"] }, personalStatus: { not: "DONE" } },
      include: { course: { select: { code: true, name: true } } },
    }),
    db.calendarEvent.findMany({ where: { userId, kind: { in: ["EXAM", "QUIZ"] }, startsAt: { gt: now, lte: new Date(horizon.getTime() + lead) } } }),
    db.reminder.findMany({ where: { userId, status: "ACTIVE" } }),
    classOccurrences(userId, now, new Date(horizon.getTime() + CLASS_LEAD_MIN * 60_000)),
  ]);
  const out: NativeNotification[] = [];
  const push = (n: NativeNotification) => {
    const t = Date.parse(n.at);
    if (t > now.getTime() && t <= horizon.getTime()) out.push(n);
  };
  const hm = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: prefs.timezone });

  for (const a of assignments) {
    const course = a.course ? ` · ${a.course.code ?? a.course.name}` : "";
    push({ key: `deadline:${a.id}`, kind: "deadline", title: `Due ${hm(a.dueAt!)}: ${a.title}`, body: `Assignment${course}`, at: new Date(a.dueAt!.getTime() - lead).toISOString(), url: "/assignments" });
  }
  for (const e of events) {
    push({ key: `exam:${e.id}`, kind: "exam", title: `${e.kind === "EXAM" ? "Exam" : "Quiz"} at ${hm(e.startsAt)}: ${e.title}`, body: e.location ?? "Calendar", at: new Date(e.startsAt.getTime() - lead).toISOString(), url: "/calendar" });
  }
  for (const r of reminders) {
    let at: Date | null = r.remindAt;
    for (let i = 0; at && at <= horizon && i < 31; i++) {
      push({ key: `reminder:${r.id}:${at.toISOString()}`, kind: "reminder", title: r.title, body: r.body ?? "Reminder", at: at.toISOString(), url: "/calendar" });
      at = nextOccurrence(r.remindAt, r.recurrence as Recurrence, r.timezone, at);
    }
  }
  for (const c of classes) {
    if (c.status !== "SCHEDULED") continue;
    const name = c.course?.code ?? c.course?.name ?? c.title;
    push({ key: `class:${c.slotId}:${c.startsAt.toISOString()}`, kind: "class", title: `${name} at ${hm(c.startsAt)}`, body: [c.room, c.title !== name ? c.title : null].filter(Boolean).join(" · ") || "Class", at: new Date(c.startsAt.getTime() - CLASS_LEAD_MIN * 60_000).toISOString(), url: "/timetable" });
  }
  // New marks / submission updates the student hasn't seen: shown once, right away (the app remembers which it showed).
  const updates = await db.activityEvent.findMany({ where: { userId, seenAt: null, createdAt: { gte: new Date(now.getTime() - 3 * 86400_000) } }, orderBy: { createdAt: "asc" }, take: 20 });
  const soon = new Date(now.getTime() + 5_000).toISOString();
  const list = out.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 180);
  return [...updates.map((u) => ({ key: `update:${u.id}`, kind: "update" as const, title: u.title, body: u.detail ?? "Open Orbit for details", at: soon, url: u.url ?? "/" })), ...list];
}
