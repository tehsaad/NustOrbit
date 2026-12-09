import "server-only";
import { db } from "@/server/db";

/** Providers whose data Orbit keeps a copy of only after the student allows it. */
export const CONSENT_PROVIDERS: ReadonlySet<string> = new Set(["qalam", "lms"]);

/** "Not now" hides the prompt for this long; an Overview banner stays in the meantime. */
export const CONSENT_SNOOZE_MS = 7 * 86400_000;

export async function hasDataConsent(userId: string): Promise<boolean> {
  const p = await db.userPreference.findUnique({ where: { userId }, select: { dataConsentAt: true } });
  return Boolean(p?.dataConsentAt);
}

export async function setDataConsent(userId: string, allowed: boolean, now = new Date()): Promise<void> {
  const data = allowed ? { dataConsentAt: now, dataConsentDeclinedAt: null } : { dataConsentAt: null, dataConsentDeclinedAt: now };
  await db.userPreference.upsert({ where: { userId }, create: { userId, timezone: process.env.ORBIT_TIMEZONE ?? "Asia/Karachi", ...data }, update: data });
}

/** Whether to show the permission prompt: never answered "Allow", and not snoozed with "Not now" in the last week. */
export function shouldAskForConsent(p: { dataConsentAt: Date | null; dataConsentDeclinedAt: Date | null }, now = new Date()): boolean {
  if (p.dataConsentAt) return false;
  return !p.dataConsentDeclinedAt || now.getTime() - p.dataConsentDeclinedAt.getTime() > CONSENT_SNOOZE_MS;
}
