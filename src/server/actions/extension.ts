"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/server/auth/session";
import { recordAudit } from "@/server/audit";
import { createExtensionToken, revokeExtensionToken } from "@/server/extension/tokens";
import type { ActionResult } from "@/lib/action-result";

/** Creates a pairing token for the Orbit browser extension. Shown once; the extension picks it up from the page. */
export async function pairExtension(_: ActionResult<string>, fd: FormData): Promise<ActionResult<string>> {
  const user = await requireUser();
  const browser = String(fd.get("browser") ?? "").trim().slice(0, 40) || "Browser";
  const token = await createExtensionToken(user.id, `Orbit extension · ${browser}`);
  await recordAudit({ userId: user.id, action: "extension.paired", targetType: "integration", targetId: "lms", metadata: { browser } });
  revalidatePath("/integrations/extension");
  return { ok: true, message: "Extension paired.", data: token };
}

export async function unpairExtension(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const ok = await revokeExtensionToken(user.id, String(fd.get("id") ?? ""));
  if (!ok) return { ok: false, error: "That extension was already removed." };
  await recordAudit({ userId: user.id, action: "extension.revoked", targetType: "integration", targetId: "lms" });
  revalidatePath("/integrations/extension");
  return { ok: true, message: "Removed. That extension can no longer send data to Orbit." };
}
