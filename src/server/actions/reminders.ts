"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { getTimezone } from "@/server/prefs";
import type { ActionResult } from "@/lib/action-result";
import { localToUtc, notFound, optId, optStr, parseForm, reqStr } from "./util";

const done = (message?: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: true, message };
};

// ── Reminders ────────────────────────────────────────────

const reminderSchema = z.object({
  id: optId,
  title: reqStr(200),
  body: optStr(1000),
  remindAt: reqStr(30),
  recurrence: z.enum(["NONE", "DAILY", "WEEKDAYS", "WEEKLY"]).default("NONE"),
  channels: z.preprocess((v) => (Array.isArray(v) ? v : v ? [v] : []), z.array(z.enum(["PUSH", "IN_APP"])).min(1, "Pick at least one channel")),
});

export async function saveReminder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const p = parseForm(reminderSchema, fd);
  if (!p.ok) return p.result;
  const tz = await getTimezone(user.id);
  const remindAt = localToUtc(p.data.remindAt, tz, "09:00");
  if (!remindAt) return { ok: false, error: "Invalid time", fieldErrors: { remindAt: ["Invalid time"] } };
  if (remindAt < new Date() && p.data.recurrence === "NONE") return { ok: false, error: "Pick a time in the future", fieldErrors: { remindAt: ["Must be in the future"] } };
  const fields = { title: p.data.title, body: p.data.body ?? null, remindAt, recurrence: p.data.recurrence, timezone: tz, channels: p.data.channels, status: "ACTIVE" as const };
  if (p.data.id) {
    const r = await db.reminder.updateMany({ where: { id: p.data.id, userId: user.id }, data: fields });
    if (!r.count) return notFound;
    return done("Reminder updated");
  }
  await db.reminder.create({ data: { ...fields, userId: user.id } });
  return done("Reminder scheduled in Orbit");
}

export async function setReminderStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const status = z.enum(["ACTIVE", "PAUSED", "DONE"]).safeParse(fd.get("status"));
  if (!status.success) return { ok: false, error: "Invalid status" };
  const r = await db.reminder.updateMany({ where: { id: String(fd.get("id") ?? ""), userId: user.id }, data: { status: status.data } });
  if (!r.count) return notFound;
  return done("Reminder updated");
}

export async function deleteReminder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const r = await db.reminder.deleteMany({ where: { id: String(fd.get("id") ?? ""), userId: user.id } });
  if (!r.count) return notFound;
  return done("Reminder deleted");
}
