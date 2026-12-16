import { overdueWhere } from "@/domain/deadlines";
import "server-only";
import { db } from "@/server/db";
import { log } from "@/server/log";
import { EXAM_ALERT_MS, digestText, examAlertFor, lastDigestTime } from "@/domain/alerts";
import { sendPush, type Payload } from "./channels";

const STALE_MS = 24 * 3600_000;
/** The reminders cron runs once a day, so a make-up class in the coming day is announced on that run. Phones also get one an hour before. */
const MAKEUP_ALERT_MS = 24 * 3600_000;

/** Claims an alert key for a user; false if another run already sent it. */
async function claim(userId: string, key: string): Promise<boolean> {
  try {
    await db.alertLog.create({ data: { userId, key } });
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return false;
    throw e;
  }
}

async function send(userId: string, key: string, payload: Payload): Promise<boolean> {
  if (!(await claim(userId, key))) return false;
  try {
    // Phones schedule the same alerts locally from /api/native/schedule, so only browsers get them here.
    const r = await sendPush(userId, payload, { phones: false });
    return r.delivered > 0;
  } catch (error) {
    log.warn("alert.push_failed", { key: key.split(":")[0], error });
    return false;
  }
}

/** Shared query for the week's pending work (digest, Claude connector). */
export async function weekAhead(userId: string, now: Date) {
  const end = new Date(now.getTime() + 7 * 86400_000);
  const [assignments, exams, overdue] = await Promise.all([
    db.assignment.findMany({ where: { userId, universityStatus: { notIn: ["SUBMITTED", "GRADED"] }, dueAt: { gte: now, lte: end } }, select: { title: true, dueAt: true }, orderBy: { dueAt: "asc" } }),
    db.calendarEvent.findMany({ where: { userId, kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gte: now, lte: end } }, select: { title: true, kind: true, startsAt: true }, orderBy: { startsAt: "asc" } }),
    db.assignment.count({ where: { userId, dueAt: { lt: now }, ...overdueWhere } }),
  ]);
  return { assignments, exams, overdue };
}

/**
 * Browser alerts that come from real dates only: quizzes and exams two days
 * ahead, make-up classes and the Sunday-evening week summary. Each is sent once per student (AlertLog). Runs from the reminders cron.
 */
export async function dispatchAlerts(now = new Date(), limit = 200) {
  let exams = 0;
  let digests = 0;
  let makeups = 0;

  // Make-up and rescheduled classes Qalam announced are off the usual timetable, so they get a heads-up.
  const extra = await db.classSession.findMany({
    where: { source: "QALAM", status: "SCHEDULED", startsAt: { gt: now, lte: new Date(now.getTime() + MAKEUP_ALERT_MS) }, user: { preference: { dataConsentAt: { not: null } } } },
    include: { course: { select: { code: true, name: true } }, user: { select: { preference: { select: { timezone: true } } } } },
    take: limit,
  });
  for (const c of extra) {
    const tz = c.user.preference?.timezone ?? "Asia/Karachi";
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(c.startsAt);
    const name = c.course ? (c.course.code ?? c.course.name) : (c.title ?? "Class");
    if (await send(c.userId, `makeup:${c.id}:${c.startsAt.getTime()}`, { title: `Make-up class ${time}: ${name}`, body: `${c.title ?? name}${c.room ? `, ${c.room}` : ""}. Announced on Qalam.`, url: "/timetable" })) makeups++;
  }

  const upcoming = await db.calendarEvent.findMany({
    where: { kind: { in: ["QUIZ", "EXAM"] }, startsAt: { gt: now, lte: new Date(now.getTime() + EXAM_ALERT_MS) }, user: { preference: { dataConsentAt: { not: null } } } },
    include: { course: { select: { code: true, name: true } }, user: { select: { preference: { select: { timezone: true } } } } },
    orderBy: { startsAt: "asc" },
    take: limit,
  });
  for (const e of upcoming) {
    const alert = examAlertFor(e, e.user.preference?.timezone ?? "Asia/Karachi");
    if (!alert || alert.at > now || now.getTime() - alert.at.getTime() > STALE_MS) continue;
    if (await send(e.userId, `exam:${e.id}:${e.startsAt.getTime()}`, { title: alert.title, body: alert.body, url: "/calendar" })) exams++;
  }

  const prefs = await db.userPreference.findMany({ where: { dataConsentAt: { not: null }, weeklyDigest: true }, select: { userId: true, timezone: true }, take: 1000 });
  for (const p of prefs) {
    try {
      const at = lastDigestTime(now, p.timezone);
      if (now.getTime() - at.getTime() < 3 * 3600_000) {
        const d = digestText(await weekAhead(p.userId, now), p.timezone);
        if (await send(p.userId, `digest:${at.getTime()}`, { ...d, url: "/assignments" })) digests++;
      }
    } catch (error) {
      log.warn("alert.user_failed", { error });
    }
  }
  return { exams, digests, makeups };
}
