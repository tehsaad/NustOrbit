import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";

/**
 * Fixed-window limiter on the shared rateLimit table (the one Better Auth uses;
 * keys here are prefixed so they never collide). Returns whether this hit is
 * allowed and, if not, how many seconds until the window resets.
 */
export async function hitRateLimit(key: string, max: number, windowSec: number, now = Date.now()): Promise<{ allowed: boolean; retryAfter: number }> {
  const windowMs = windowSec * 1000;
  const row = await db.rateLimit.findUnique({ where: { key } });
  if (!row || now - Number(row.lastRequest) >= windowMs) {
    await db.rateLimit.upsert({ where: { key }, create: { id: randomUUID(), key, count: 1, lastRequest: BigInt(now) }, update: { count: 1, lastRequest: BigInt(now) } });
    return { allowed: true, retryAfter: 0 };
  }
  if (row.count >= max) return { allowed: false, retryAfter: Math.max(1, Math.ceil((Number(row.lastRequest) + windowMs - now) / 1000)) };
  await db.rateLimit.update({ where: { key }, data: { count: { increment: 1 } } });
  return { allowed: true, retryAfter: 0 };
}

/** The caller's IP as Vercel reports it, for limits on unauthenticated endpoints. */
export function clientIp(headers: Headers): string {
  return headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? headers.get("x-real-ip") ?? "unknown";
}
