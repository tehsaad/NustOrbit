"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { getTimezone } from "@/server/prefs";
import type { ActionResult } from "@/lib/action-result";
import * as hub from "@/server/class-hub";
import { POST_KINDS, type PostKind } from "@/domain/class-hub";
import { localToUtc, optStr, parseForm, reqStr } from "./util";

const after = <T,>(r: ActionResult<T>): ActionResult<T> => {
  if (r.ok) revalidatePath("/", "layout");
  return r;
};
const id = (fd: FormData, key: string) => String(fd.get(key) ?? "").slice(0, 64);

export async function createClassHub(_: ActionResult, fd: FormData): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const p = parseForm(z.object({ name: reqStr(80), section: optStr(60) }), fd);
  if (!p.ok) return p.result as ActionResult<{ id: string }>;
  return after(await hub.createHub(user.id, p.data));
}

export async function joinClassHub(_: ActionResult, fd: FormData): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  return after(await hub.joinHub(user.id, String(fd.get("code") ?? "").slice(0, 300)));
}

export async function leaveClassHub(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  return after(await hub.leaveHub(user.id, id(fd, "hubId")));
}

export async function deleteClassHub(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  return after(await hub.deleteHub(user.id, id(fd, "hubId")));
}

export async function updateClassHub(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const op = String(fd.get("op") ?? "");
  const hubId = id(fd, "hubId");
  if (op === "rename") return after(await hub.updateHub(user.id, hubId, { name: String(fd.get("name") ?? ""), section: String(fd.get("section") ?? "") }));
  if (op === "new-code") return after(await hub.updateHub(user.id, hubId, { newCode: true }));
  if (op === "open" || op === "close") return after(await hub.updateHub(user.id, hubId, { joinOpen: op === "open" }));
  if (op === "mute" || op === "unmute") return after(await hub.setMuted(user.id, hubId, op === "mute"));
  return { ok: false, error: "Unknown action" };
}

export async function manageClassMember(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const op = String(fd.get("op") ?? "");
  const hubId = id(fd, "hubId");
  const memberId = id(fd, "memberId");
  if (op === "make-cr") return after(await hub.setRole(user.id, hubId, memberId, "CO_CR"));
  if (op === "make-member") return after(await hub.setRole(user.id, hubId, memberId, "MEMBER"));
  if (op === "transfer") return after(await hub.transferOwnership(user.id, hubId, memberId));
  if (op === "remove") return after(await hub.removeMember(user.id, hubId, memberId));
  if (op === "unban") return after(await hub.liftBan(user.id, hubId, id(fd, "userId")));
  return { ok: false, error: "Unknown action" };
}

const postSchema = z.object({
  hubId: reqStr(64),
  id: optStr(64),
  kind: z.enum(POST_KINDS as [PostKind, ...PostKind[]]),
  title: reqStr(200),
  body: optStr(2000),
  courseCode: optStr(40),
  courseName: optStr(200),
  date: optStr(10),
  start: optStr(5),
  end: optStr(5),
  room: optStr(100),
});

export async function saveClassPost(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const p = parseForm(postSchema, fd);
  if (!p.ok) return p.result;
  const tz = await getTimezone(user.id);
  const d = p.data;
  const startsAt = d.date ? localToUtc(`${d.date}T${d.start ?? "09:00"}`, tz) : undefined;
  const endsAt = d.date && d.end ? localToUtc(`${d.date}T${d.end}`, tz) : undefined;
  const r = await hub.savePost(user.id, d.hubId, { id: d.id, kind: d.kind, title: d.title, body: d.body, courseCode: d.courseCode, courseName: d.courseName, startsAt, endsAt, room: d.room });
  if (!r.ok && r.fieldErrors?.startsAt) r.fieldErrors.date = r.fieldErrors.startsAt;
  if (!r.ok && r.fieldErrors?.endsAt) r.fieldErrors.end = r.fieldErrors.endsAt;
  return after(r.ok ? { ok: true, message: r.message } : r);
}

export async function moderateClassPost(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const op = String(fd.get("op") ?? "");
  const postId = id(fd, "postId");
  if (op === "delete") return after(await hub.deletePost(user.id, postId));
  if (op === "report") return after(await hub.reportPost(user.id, postId, String(fd.get("reason") ?? "")));
  if (op === "restore") return after(await hub.restorePost(user.id, postId));
  return { ok: false, error: "Unknown action" };
}
