import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/server/db";

/**
 * Pairing tokens for the Orbit LMS browser extension. A token can do one thing:
 * send the signed-in student's own LMS pages (as structured data) to their Orbit
 * account. It can't read Orbit data. Random, shown once, stored only as a hash.
 */

export const EXTENSION_TOKEN_PREFIX = "orbx_";
const MAX_TOKENS_PER_USER = 5;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export async function createExtensionToken(userId: string, name: string): Promise<string> {
  const token = `${EXTENSION_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  // Keep a few devices; the oldest pairing goes when a new one would exceed the cap.
  const existing = await db.extensionToken.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { id: true } });
  const stale = existing.slice(MAX_TOKENS_PER_USER - 1).map((t) => t.id);
  if (stale.length) await db.extensionToken.deleteMany({ where: { id: { in: stale } } });
  await db.extensionToken.create({ data: { userId, name: name.slice(0, 80), tokenHash: hash(token) } });
  return token;
}

/** The user a `Authorization: Bearer orbx_…` header belongs to, or null. */
export async function authenticateExtension(request: Request, now = new Date()): Promise<{ userId: string; tokenId: string } | null> {
  const m = /^Bearer\s+(orbx_[A-Za-z0-9_-]{20,100})$/.exec(request.headers.get("authorization") ?? "");
  if (!m) return null;
  const row = await db.extensionToken.findUnique({ where: { tokenHash: hash(m[1]) }, select: { id: true, userId: true, lastUsedAt: true } });
  if (!row) return null;
  // Writing on every request is unnecessary; a minute's precision is plenty.
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000) {
    await db.extensionToken.update({ where: { id: row.id }, data: { lastUsedAt: now } });
  }
  return { userId: row.userId, tokenId: row.id };
}

export async function listExtensionTokens(userId: string) {
  return db.extensionToken.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, createdAt: true, lastUsedAt: true } });
}

export async function revokeExtensionToken(userId: string, id: string): Promise<boolean> {
  const r = await db.extensionToken.deleteMany({ where: { id, userId } });
  return r.count > 0;
}
