"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { recordAudit } from "@/server/audit";
import { setDataConsent } from "@/server/consent";
import { runSync } from "@/server/integrations/sync";
import { SYNC_HANDLERS } from "@/server/integrations/handlers";
import { log } from "@/server/log";
import type { ActionResult } from "@/lib/action-result";

/** "Allow": keep a copy of the student's university records, and fetch them now. */
export async function allowDataStorage(): Promise<ActionResult> {
  const user = await requireUser();
  await setDataConsent(user.id, true);
  await recordAudit({ userId: user.id, action: "privacy.data_storage_allowed" });
  const connections = await db.integrationConnection.findMany({ where: { userId: user.id, provider: { in: ["qalam", "lms"] }, status: { in: ["CONNECTED", "ERROR"] } } });
  after(async () => {
    for (const c of connections) {
      const handler = SYNC_HANDLERS[c.provider];
      if (handler) await runSync(c, "connect", handler).catch((error) => log.warn("consent.first_sync_failed", { provider: c.provider, error }));
    }
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Thanks. Orbit is fetching your records now." };
}

/** "Not now": nothing is fetched; the prompt comes back in a week. */
export async function declineDataStorage(): Promise<ActionResult> {
  const user = await requireUser();
  await setDataConsent(user.id, false);
  await recordAudit({ userId: user.id, action: "privacy.data_storage_declined" });
  revalidatePath("/", "layout");
  return { ok: true, message: "Orbit won't fetch your records. You can allow it any time in Settings." };
}
