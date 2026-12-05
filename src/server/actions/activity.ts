"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { runSync } from "@/server/integrations/sync";
import { SYNC_HANDLERS } from "@/server/integrations/handlers";
import type { ActionResult } from "@/lib/action-result";

export async function markActivitySeen(_: ActionResult): Promise<ActionResult> {
  const user = await requireUser();
  await db.activityEvent.updateMany({ where: { userId: user.id, seenAt: null }, data: { seenAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: true };
}

const STALE_MS = 15 * 60_000;

/**
 * Called when Orbit opens: re-syncs Qalam and the LMS if their last sync is
 * older than 15 minutes. Returns how many new updates were found.
 */
export async function syncIfStale(): Promise<{ synced: string[]; newUpdates: number }> {
  const user = await requireUser();
  const since = new Date();
  const conns = await db.integrationConnection.findMany({
    where: {
      userId: user.id,
      provider: { in: ["qalam", "lms"] },
      status: { in: ["CONNECTED", "ERROR"] },
      OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: new Date(Date.now() - STALE_MS) } }],
    },
  });
  const results = await Promise.all(conns.map((c) => runSync(c, "manual", SYNC_HANDLERS[c.provider])));
  const synced = conns.filter((_, i) => results[i].status === "SUCCESS" || results[i].status === "PARTIAL").map((c) => c.provider);
  const newUpdates = await db.activityEvent.count({ where: { userId: user.id, createdAt: { gte: since } } });
  if (synced.length) revalidatePath("/", "layout");
  return { synced, newUpdates };
}
