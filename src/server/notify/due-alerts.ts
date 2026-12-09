import "server-only";
import { db } from "@/server/db";
import { log } from "@/server/log";
import { DUE_ALERT_MS, dueAlertFor } from "@/domain/due-alerts";
import { sendPush } from "./channels";

/**
 * Sends each unsubmitted assignment's "due in 2 days" alert to the student's
 * browsers. Phones schedule the same alert locally, so they're left out.
 * Each assignment is claimed once (dueAlertSentAt), so overlapping cron runs
 * never send it twice. Runs from the reminders cron, every 10 minutes.
 */
export async function dispatchDueAlerts(now = new Date(), limit = 200) {
  const due = await db.assignment.findMany({
    where: { dueAlertSentAt: null, dueAt: { gt: now, lte: new Date(now.getTime() + DUE_ALERT_MS) } },
    include: { course: { select: { code: true, name: true } }, user: { select: { preference: { select: { timezone: true, dataConsentAt: true } } } } },
    orderBy: { dueAt: "asc" },
    take: limit,
  });
  let sent = 0;
  for (const a of due) {
    const claimed = await db.assignment.updateMany({ where: { id: a.id, dueAlertSentAt: null }, data: { dueAlertSentAt: now } });
    if (claimed.count === 0) continue;
    const pref = a.user.preference;
    const alert = dueAlertFor(a, pref?.timezone ?? "Asia/Karachi");
    // Skipped on purpose: submitted, posted inside the two days, the student hasn't allowed Orbit to keep their data, or the alert time is more than a day stale.
    if (!alert || !pref?.dataConsentAt || now.getTime() - alert.at.getTime() > 24 * 3600_000) continue;
    try {
      const r = await sendPush(a.userId, { title: alert.title, body: alert.body, url: "/assignments" }, { phones: false });
      if (r.delivered > 0) sent++;
    } catch (error) {
      log.warn("due_alert.push_failed", { assignmentId: a.id, error });
    }
  }
  return { checked: due.length, sent };
}
