import "server-only";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { nextOccurrence, type Recurrence } from "@/domain/reminders";
import { NOTIFY_KINDS } from "@/domain/activity";
import { DUE_ALERT_MS, dueAlertFor } from "@/domain/due-alerts";
import { EXAM_ALERT_MS, digestText, examAlertFor, nextDigestTimes, reflectionFor } from "@/domain/alerts";
import { classOccurrences } from "./schedule";
import { weekAhead } from "@/server/notify/alerts";

export type NativeNotification = {
  /** Stable key so the app can replace instead of duplicating. */
  key: string;
  kind: "reminder" | "deadline" | "update" | "exam" | "digest" | "reflection" | "class";
  title: string;
  body: string;
  /** When the phone should show the notification (ISO, UTC). */
  at: string;
  /** In-app path opened when the notification is tapped. */
  url: string;
};

/**
 * Upcoming notifications for the Android app to schedule locally. Orbit keeps
 * these few on purpose: new marks and new assignments (right away), an alert two
 * days before each unsubmitted assignment is due, two days before each quiz or
 * exam on the calendar, reminders the student set themselves, the Sunday week
 * summary, and (opt-in) a note prompt after each class. The app replaces its whole schedule with
 * this list each time it syncs, so changes in Orbit reach the phone.
 */
export async function nativeSchedule(userId: string, now = new Date(), days = 14): Promise<NativeNotification[]> {
  const prefs = await getPrefs(userId);
  const horizon = new Date(now.getTime() + days * 86400_000);
  const [assignments, reminders] = await Promise.all([
    db.assignment.findMany({
      where: { userId, dueAt: { gt: new Date(now.getTime() + DUE_ALERT_MS), lte: new Date(horizon.getTime() + DUE_ALERT_MS) }, universityStatus: { notIn: ["SUBMITTED", "GRADED"] } },
      include: { course: { select: { code: true, name: true } } },
    }),
    db.reminder.findMany({ where: { userId, status: "ACTIVE" } }),
  ]);
  const out: NativeNotification[] = [];
  const push = (n: NativeNotification) => {
    const t = Date.parse(n.at);
    if (t > now.getTime() && t <= horizon.getTime()) out.push(n);
  };

  // Make-up / rescheduled classes Qalam announced: a heads-up an hour before, since they're off the usual timetable.
  const extra = await db.classSession.findMany({ where: { userId, source: { in: ["QALAM", "CLASS_HUB"] }, status: "SCHEDULED", startsAt: { gt: now, lte: new Date(horizon.getTime() + 3600_000) } }, include: { course: { select: { code: true, name: true } } } });
  for (const c of extra) {
    const name = c.course ? (c.course.code ?? c.course.name) : (c.title ?? "Class");
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: prefs.timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(c.startsAt);
    push({ key: `makeup:${c.id}:${c.startsAt.getTime()}`, kind: "class", title: `Make-up class at ${time}: ${name}`, body: `${c.title ?? name}${c.room ? `, ${c.room}` : ""}. ${c.source === "CLASS_HUB" ? "Posted by your CR." : "Announced on Qalam."}`, at: new Date(c.startsAt.getTime() - 3600_000).toISOString(), url: "/timetable" });
  }

  for (const a of assignments) {
    const alert = dueAlertFor(a, prefs.timezone);
    if (alert) push({ key: `deadline:${a.id}`, kind: "deadline", title: alert.title, body: alert.body, at: alert.at.toISOString(), url: "/assignments" });
  }
  const exams = await db.calendarEvent.findMany({ where: { userId, kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gt: now, lte: new Date(horizon.getTime() + EXAM_ALERT_MS) } }, include: { course: { select: { code: true, name: true } } } });
  for (const e of exams) {
    const alert = examAlertFor(e, prefs.timezone);
    if (!alert) continue;
    // Only future alert times: the app re-schedules on every sync, so a past time would show again each time.
    push({ key: `exam:${e.id}:${e.startsAt.getTime()}`, kind: "exam", title: alert.title, body: alert.body, at: alert.at.toISOString(), url: "/calendar" });
  }
  if (prefs.weeklyDigest) {
    const d = digestText(await weekAhead(userId, now), prefs.timezone);
    nextDigestTimes(now, prefs.timezone, 2).forEach((t, i) =>
      push({ key: `digest:${t.getTime()}`, kind: "digest", title: d.title, body: i === 0 ? d.body : "Open Orbit to see what's pending this week.", at: t.toISOString(), url: "/tasks" }),
    );
  }
  if (prefs.classReflection) {
    for (const c of await classOccurrences(userId, now, new Date(Math.min(horizon.getTime(), now.getTime() + 7 * 86400_000)))) {
      if (c.status === "CANCELLED") continue;
      const r = reflectionFor(c);
      push({ key: `reflect:${c.slotId}:${c.startsAt.getTime()}`, kind: "reflection", title: r.title, body: r.body, at: r.at.toISOString(), url: r.url });
    }
  }
  for (const r of reminders) {
    let at: Date | null = r.remindAt;
    for (let i = 0; at && at <= horizon && i < 31; i++) {
      push({ key: `reminder:${r.id}:${at.toISOString()}`, kind: "reminder", title: r.title, body: r.body ?? "Reminder", at: at.toISOString(), url: "/calendar" });
      at = nextOccurrence(r.remindAt, r.recurrence as Recurrence, r.timezone, at);
    }
  }
  // New marks and new assignments the student hasn't seen: shown once, right away (the app remembers which it showed).
  const updates = await db.activityEvent.findMany({
    where: { userId, seenAt: null, kind: { in: [...NOTIFY_KINDS] }, createdAt: { gte: new Date(now.getTime() - 3 * 86400_000) } },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  const soon = new Date(now.getTime() + 5_000).toISOString();
  const list = out.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 180);
  return [...updates.map((u) => ({ key: `update:${u.id}`, kind: "update" as const, title: u.title, body: u.detail ?? "Open Orbit for details", at: soon, url: u.url ?? "/dashboard" })), ...list];
}
