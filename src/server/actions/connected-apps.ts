"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/server/auth/session";
import { recordAudit } from "@/server/audit";
import { disconnectApp } from "@/server/oauth/core";
import type { ActionResult } from "@/lib/action-result";

/** Ends a connector's access (e.g. Claude) right away: its tokens stop working. */
export async function disconnectConnectedApp(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const ok = await disconnectApp(user.id, String(fd.get("id") ?? ""));
  if (!ok) return { ok: false, error: "That connection was already removed." };
  await recordAudit({ userId: user.id, action: "oauth.connector_revoked" });
  revalidatePath("/settings");
  return { ok: true, message: "Disconnected. It can no longer read your Orbit data." };
}
