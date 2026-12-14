"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { runSync } from "@/server/integrations/sync";
import { SYNC_HANDLERS } from "@/server/integrations/handlers";
import { extensionOnly } from "@/server/integrations/providers/lms";
import type { ActionResult } from "@/lib/action-result";

export async function markActivitySeen(_: ActionResult): Promise<ActionResult> {
  const user = await requireUser();
  await db.activityEvent.updateMany({ where: { userId: user.id, seenAt: null }, data: { seenAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: true };
}

const STALE_MS = 15 * 60_000;
/** "Sync now" re-fetches even fresh data, but not twice within this window. */
const MANUAL_GAP_MS = 60_000;

export type SyncOutcome = {
  synced: string[];
  newUpdates: number;
  /** Per source: what happened, in words a student can act on. */
  results: { provider: string; ok: boolean; message: string }[];
  /** The LMS is fed only by the browser extension, so the page should ask it to sync. */
  lmsViaExtension: boolean;
};

async function syncFor(userId: string, olderThanMs: number): Promise<SyncOutcome> {
  const since = new Date();
  const conns = await db.integrationConnection.findMany({
    where: {
      userId,
      provider: { in: ["qalam", "lms"] },
      status: { in: ["CONNECTED", "ERROR"] },
    },
  });
  const lmsViaExtension = conns.some((c) => extensionOnly(c));
  // The server can't fetch an extension-only LMS; trying would only mark it as failing.
  const due = conns.filter((c) => !extensionOnly(c) && (!c.lastSyncAt || c.lastSyncAt.getTime() < Date.now() - olderThanMs));
  const runs = await Promise.all(due.map((c) => runSync(c, "manual", SYNC_HANDLERS[c.provider])));
  const results = due.map((c, i) => {
    const r = runs[i];
    const name = c.provider === "qalam" ? "Qalam" : "LMS";
    const ok = r.status === "SUCCESS" || r.status === "PARTIAL";
    return { provider: c.provider, ok, message: ok ? `${name} synced` : `${name}: ${r.error ?? "couldn't sync"}` };
  });
  const synced = results.filter((r) => r.ok).map((r) => r.provider);
  const newUpdates = await db.activityEvent.count({ where: { userId, createdAt: { gte: since } } });
  if (synced.length) revalidatePath("/", "layout");
  return { synced, newUpdates, results, lmsViaExtension };
}

/**
 * Called when Orbit opens or comes back into view: re-syncs Qalam and the LMS
 * if their last sync is older than 15 minutes.
 */
export async function syncIfStale(): Promise<SyncOutcome> {
  const user = await requireUser();
  return syncFor(user.id, STALE_MS);
}

/** The "Sync now" button: fetches Qalam and the LMS straight away. */
export async function syncEverythingNow(): Promise<SyncOutcome> {
  const user = await requireUser();
  return syncFor(user.id, MANUAL_GAP_MS);
}
