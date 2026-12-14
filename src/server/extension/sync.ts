import "server-only";
import { db } from "@/server/db";
import { runSync } from "@/server/integrations/sync";
import { hitRateLimit } from "@/server/rate-limit";
import { extensionPayloadSchema, importExtensionPayload, lmsHostAllowed } from "@/server/integrations/providers/lms-extension";

/** At most this many extension syncs per student per hour (the extension itself syncs every few hours). */
export const EXTENSION_SYNCS_PER_HOUR = 12;

export type ExtensionSyncResult =
  | { ok: true; status: "SUCCESS" | "PARTIAL"; created: number; updated: number; warnings?: string[]; otherSections?: number }
  | { ok: false; httpStatus: number; error: string; retryAfter?: number };

/** Validates and imports one extension payload into the student's LMS connection. */
export async function syncFromExtension(userId: string, body: unknown): Promise<ExtensionSyncResult> {
  const limit = await hitRateLimit(`ext-sync:${userId}`, EXTENSION_SYNCS_PER_HOUR, 3600);
  if (!limit.allowed) return { ok: false, httpStatus: 429, error: "Too many syncs. Orbit will accept the next one later.", retryAfter: limit.retryAfter };
  const parsed = extensionPayloadSchema.safeParse(body);
  if (!parsed.success) return { ok: false, httpStatus: 400, error: `Orbit couldn't read what the extension sent (${parsed.error.issues[0]?.path.join(".") || "body"}). Update the extension.` };
  if (!lmsHostAllowed(parsed.data.lmsHost)) return { ok: false, httpStatus: 400, error: `Orbit only accepts data from ${process.env.LMS_ALLOWED_HOSTS ?? "lms.nust.edu.pk"}.` };

  let conn = await db.integrationConnection.upsert({
    where: { userId_provider: { userId, provider: "lms" } },
    create: { userId, provider: "lms", status: "CONNECTED", accountLabel: "Browser extension", config: { method: "extension" } },
    update: {},
  });
  const credentials = await db.encryptedCredential.count({ where: { connectionId: conn.id } });
  // The extension proves a live LMS session, so it (re)activates the connection.
  // A connection with no stored link or token is then fed by the extension alone.
  if (conn.status !== "CONNECTED" && conn.status !== "ERROR") {
    conn = await db.integrationConnection.update({ where: { id: conn.id }, data: { status: "CONNECTED", lastError: null } });
  }
  if (credentials === 0 && (conn.config as { method?: string } | null)?.method !== "extension") {
    conn = await db.integrationConnection.update({ where: { id: conn.id }, data: { accountLabel: "Browser extension", grantedScopes: [], config: { method: "extension" } } });
  }

  const payload = parsed.data;
  const r = await runSync(conn, "extension", () => importExtensionPayload(userId, payload));
  if (r.status === "SKIPPED") return { ok: false, httpStatus: 409, error: r.error ?? "A sync is already running." };
  if (r.status === "FAILED") return { ok: false, httpStatus: 502, error: r.error ?? "Sync failed." };
  return { ok: true, status: r.status, created: r.created, updated: r.updated, warnings: r.warnings, otherSections: r.otherSections ?? 0 };
}

/** What the extension popup shows about the paired account. */
export async function extensionStatus(userId: string) {
  const [user, conn] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { name: true } }),
    db.integrationConnection.findUnique({ where: { userId_provider: { userId, provider: "lms" } }, select: { status: true, lastSuccessAt: true, lastError: true } }),
  ]);
  return { name: user?.name ?? null, lms: conn ? { status: conn.status, lastSuccessAt: conn.lastSuccessAt?.toISOString() ?? null, lastError: conn.lastError } : null };
}
