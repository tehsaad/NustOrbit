import "server-only";
import { db } from "@/server/db";
import { log } from "@/server/log";
import { recordAudit } from "@/server/audit";
import { ProviderAuthError, ProviderConfigError, describeError } from "./errors";
import { ACTIVITY_PROVIDERS, recordActivity, takeSnapshot } from "@/server/activity";
import type { IntegrationConnection } from "@/generated/prisma/client";
import { CONSENT_PROVIDERS, hasDataConsent } from "@/server/consent";

export type SyncCounts = { created: number; updated: number; warnings?: string[]; /** LMS items left out because they are for another section. */ otherSections?: number };
export type SyncHandler = (connection: IntegrationConnection) => Promise<SyncCounts>;

const LEASE_MS = 5 * 60_000;
const RUN_TIMEOUT_MS = 90_000;

/**
 * Runs one sync for a connection with:
 * - a DB lease so concurrent triggers (cron + manual) don't overlap,
 * - a hard timeout,
 * - status bookkeeping (SyncRun + connection.lastSyncAt/lastSuccessAt/lastError),
 * - auth failures moving the connection to NEEDS_REAUTH (pausing future syncs).
 */
export async function runSync(connection: IntegrationConnection, trigger: "manual" | "cron" | "connect" | "extension", handler: SyncHandler) {
  const now = new Date();
  // University records are copied into Orbit only once the student has allowed it.
  if (CONSENT_PROVIDERS.has(connection.provider) && !(await hasDataConsent(connection.userId))) {
    return { status: "SKIPPED" as const, error: "Orbit is waiting for your permission to keep a copy of your university records. Allow it from the prompt or in Settings." };
  }
  const lease = await db.integrationConnection.updateMany({
    where: { id: connection.id, status: { in: ["CONNECTED", "ERROR"] }, OR: [{ syncLockedUntil: null }, { syncLockedUntil: { lt: now } }] },
    data: { syncLockedUntil: new Date(now.getTime() + LEASE_MS) },
  });
  if (lease.count === 0) {
    return { status: "SKIPPED" as const, error: "A sync is already running or the connection is not active." };
  }

  const run = await db.syncRun.create({ data: { userId: connection.userId, connectionId: connection.id, provider: connection.provider, trigger } });
  // "What's new": diff university data around the sync. The first successful
  // sync only sets the baseline, so existing marks count as old, not new.
  const activitySource = ACTIVITY_PROVIDERS[connection.provider];
  const hadBaseline = Boolean(connection.lastSuccessAt);
  const before = activitySource && hadBaseline ? await takeSnapshot(connection.userId, activitySource) : null;
  try {
    const counts = await Promise.race([
      handler(connection),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Sync timed out")), RUN_TIMEOUT_MS)),
    ]);
    if (before && activitySource) {
      try {
        await recordActivity(connection.userId, before, await takeSnapshot(connection.userId, activitySource));
      } catch (error) {
        log.warn("activity.record_failed", { provider: connection.provider, error });
      }
    }
    const status = counts.warnings?.length ? ("PARTIAL" as const) : ("SUCCESS" as const);
    await db.$transaction([
      db.syncRun.update({ where: { id: run.id }, data: { status, created: counts.created, updated: counts.updated, error: counts.warnings?.join("\n").slice(0, 2000) ?? null, finishedAt: new Date() } }),
      db.integrationConnection.update({
        where: { id: connection.id },
        data: { status: "CONNECTED", lastSyncAt: new Date(), lastSuccessAt: new Date(), lastError: null, syncLockedUntil: null },
      }),
    ]);
    return { status, ...counts };
  } catch (e) {
    const message = describeError(e);
    const needsReauth = e instanceof ProviderAuthError;
    log.warn("sync.failed", { provider: connection.provider, connectionId: connection.id, error: message, needsReauth });
    await db.$transaction([
      db.syncRun.update({ where: { id: run.id }, data: { status: "FAILED", error: message, finishedAt: new Date() } }),
      db.integrationConnection.update({
        where: { id: connection.id },
        data: { status: needsReauth ? "NEEDS_REAUTH" : "ERROR", lastSyncAt: new Date(), lastError: message, syncLockedUntil: null },
      }),
    ]);
    if (needsReauth) await recordAudit({ userId: connection.userId, action: "integration.needs_reauth", targetType: "integration", targetId: connection.provider });
    return { status: "FAILED" as const, error: message, configError: e instanceof ProviderConfigError };
  }
}
