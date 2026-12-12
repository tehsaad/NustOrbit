import "server-only";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { nextOccurrence, type Recurrence } from "@/domain/reminders";
import { NOTIFY_KINDS } from "@/domain/activity";
import { DUE_ALERT_MS, dueAlertFor } from "@/domain/due-alerts";

export type NativeNotification = {
  /** Stable key so the app can replace instead of duplicating. */
  key: string;
  kind: "reminder" | "deadline" | "update";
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
 * days before each unsubmitted assignment is due, and reminders the student set
 * themselves. No class or exam alerts. The app replaces its whole schedule with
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

  for (const a of assignments) {
    const alert = dueAlertFor(a, prefs.timezone);
    if (alert) push({ key: `deadline:${a.id}`, kind: "deadline", title: alert.title, body: alert.body, at: alert.at.toISOString(), url: "/assignments" });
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
