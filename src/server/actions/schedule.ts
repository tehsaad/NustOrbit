"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { getTimezone } from "@/server/prefs";
import type { ActionResult } from "@/lib/action-result";
import { isValidTimeZone } from "@/domain/time";
import { parseGradeScale } from "@/domain/gpa";
import { checkbox, localToUtc, optId, optNum, optStr, ownedCourseId, parseForm, reqStr } from "./util";

const done = (message: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: true, message };
};

// Timetable, class changes and attendance come only from Qalam: there are no actions to edit them.

const eventSchema = z.object({
  id: optId,
  title: reqStr(200),
  kind: z.enum(["CLASS", "EXAM", "QUIZ", "DEADLINE", "STUDY", "PERSONAL", "OTHER"]),
  courseId: optId,
  startsAt: reqStr(30),
  endsAt: optStr(30),
  allDay: checkbox,
  location: optStr(200),
  description: optStr(5000),
  remindMinutes: optNum(0, 60 * 24 * 14),
});

export async function saveEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const p = parseForm(eventSchema, fd);
  if (!p.ok) return p.result;
  const tz = await getTimezone(user.id);
  const startsAt = localToUtc(p.data.startsAt, tz, "00:00");
  if (!startsAt) return { ok: false, error: "Invalid start", fieldErrors: { startsAt: ["Invalid date"] } };
  const endsAt = localToUtc(p.data.endsAt, tz, "23:59") ?? new Date(startsAt.getTime() + (p.data.allDay ? 24 * 3600_000 : 3600_000));
  if (endsAt < startsAt) return { ok: false, error: "End must be after start", fieldErrors: { endsAt: ["End must be after start"] } };
  const fields = {
    title: p.data.title,
    kind: p.data.kind,
    courseId: await ownedCourseId(user.id, p.data.courseId),
    startsAt,
    endsAt,
    allDay: p.data.allDay,
    location: p.data.location ?? null,
    description: p.data.description ?? null,
  };
  let eventId = p.data.id;
  if (eventId) {
    // Externally owned events are read-only in Orbit.
    const r = await db.calendarEvent.updateMany({ where: { id: eventId, userId: user.id, readOnly: false }, data: { ...fields, syncStatus: "LOCAL_ONLY" } });
    if (!r.count) return { ok: false, error: "This event is owned by another calendar and can't be edited in Orbit." };
  } else {
    const ev = await db.calendarEvent.create({ data: { ...fields, userId: user.id, source: "ORBIT" } });
    eventId = ev.id;
  }
  if (p.data.remindMinutes != null) {
    const remindAt = new Date(startsAt.getTime() - p.data.remindMinutes * 60_000);
    if (remindAt > new Date()) {
      await db.reminder.create({
        data: { userId: user.id, title: p.data.title, body: `Starts ${p.data.remindMinutes} min after this reminder`, remindAt, timezone: tz, targetType: "event", targetId: eventId, channels: ["PUSH", "IN_APP"] },
      });
    }
  }
  return done(p.data.id ? "Event updated" : "Event created");
}

/** Drag-and-drop / quick reschedule for Orbit-owned events only. */
export async function rescheduleEvent(input: { id: string; startsAt: string; endsAt: string }): Promise<ActionResult> {
  const user = await requireUser();
  const s = new Date(input.startsAt);
  const e = new Date(input.endsAt);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return { ok: false, error: "Invalid time" };
  const r = await db.calendarEvent.updateMany({ where: { id: input.id, userId: user.id, readOnly: false, source: "ORBIT" }, data: { startsAt: s, endsAt: e } });
  if (!r.count) return { ok: false, error: "Only events created in Orbit can be moved here." };
  return done("Event moved");
}

export async function deleteEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const r = await db.calendarEvent.deleteMany({ where: { id: String(fd.get("id") ?? ""), userId: user.id, readOnly: false } });
  if (!r.count) return { ok: false, error: "Only events created in Orbit can be deleted here." };
  return done("Event deleted");
}

// ── Settings ─────────────────────────────────────────────

const prefSchema = z.object({
  timezone: reqStr(64).refine(isValidTimeZone, "Unknown timezone"),
  attendanceThresholdPct: optNum(1, 100),
  attendancePolicyNote: optStr(500),
  attendanceLateAs: z.enum(["present", "absent"]),
  attendanceLeaveAs: z.enum(["absent", "present", "excluded"]),
  defaultTargetPct: optNum(0, 100),
  weekStartsOn: z.coerce.number().int().min(0).max(6),
  defaultReminderMinutes: z.coerce.number().int().min(0).max(10080),
  notifyPush: checkbox,
  notifyEmail: checkbox,
  weeklyDigest: checkbox,
  classReflection: checkbox,
  gradeScale: optStr(1000),
  gradeScaleNote: optStr(500),
  gradeRepeatPolicy: z.enum(["latest", "best", "all"]).default("latest"),
  lmsSection: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().regex(/^[A-Ha-h]$/, "One letter, A to H").optional()),
});

export async function savePreferences(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const p = parseForm(prefSchema, fd);
  if (!p.ok) return p.result;
  let gradeScale: string | null = null;
  if (p.data.gradeScale) {
    const scale = parseGradeScale(p.data.gradeScale);
    if (!scale.ok) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: { gradeScale: scale.errors } };
    gradeScale = scale.normalized;
  }
  const data = {
    ...p.data,
    attendanceThresholdPct: p.data.attendanceThresholdPct ?? null,
    attendancePolicyNote: p.data.attendancePolicyNote ?? null,
    defaultTargetPct: p.data.defaultTargetPct ?? null,
    gradeScale,
    gradeScaleNote: p.data.gradeScaleNote ?? null,
    lmsSection: p.data.lmsSection?.toUpperCase() ?? null,
  };
  await db.userPreference.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  return done("Preferences saved");
}
