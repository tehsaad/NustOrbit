import "server-only";
import { createSign } from "node:crypto";
import { db } from "@/server/db";
import { log } from "@/server/log";

/**
 * Firebase Cloud Messaging (HTTP v1) for the Orbit Android app: delivers
 * notifications even when the app is closed. Configured with
 * FIREBASE_SERVICE_ACCOUNT (the service-account JSON from Firebase console →
 * Project settings → Service accounts, raw or base64). No Firebase SDK needed.
 */

type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };

export type FcmPayload = { title: string; body?: string | null; url?: string };

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

export function parseServiceAccount(raw: string | undefined | null): ServiceAccount | null {
  if (!raw?.trim()) return null;
  const text = raw.trim().startsWith("{") ? raw.trim() : Buffer.from(raw.trim(), "base64").toString("utf8");
  try {
    const sa = JSON.parse(text) as Partial<ServiceAccount>;
    if (!sa.project_id || !sa.client_email || !sa.private_key) return null;
    return { project_id: sa.project_id, client_email: sa.client_email, private_key: sa.private_key, token_uri: sa.token_uri };
  } catch {
    return null;
  }
}

export function fcmConfigured(): boolean {
  return parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT) != null;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** Signed JWT for Google's OAuth token exchange (RS256). */
export function serviceAccountJwt(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: sa.token_uri ?? "https://oauth2.googleapis.com/token", iat: nowSec, exp: nowSec + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
}

let cachedToken: { value: string; expiresAt: number; email: string } | null = null;

async function accessToken(sa: ServiceAccount, fetcher: typeof fetch): Promise<string> {
  if (cachedToken && cachedToken.email === sa.client_email && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const res = await fetcher(sa.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: serviceAccountJwt(sa) }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !json.access_token) throw new Error(`Firebase auth failed (${json.error ?? res.status})`);
  cachedToken = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000, email: sa.client_email };
  return json.access_token;
}

export function _resetFcmTokenCache() {
  cachedToken = null;
}

/** Sends to every registered Android device of the user; removes tokens FCM reports as gone. */
export async function sendFcm(userId: string, payload: FcmPayload, fetcher: typeof fetch = fetch): Promise<{ delivered: number; error?: string }> {
  const sa = parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT);
  if (!sa) return { delivered: 0, error: "Firebase is not configured" };
  const devices = await db.deviceToken.findMany({ where: { userId } });
  if (devices.length === 0) return { delivered: 0, error: "No devices (Orbit app) have registered for notifications" };
  let token: string;
  try {
    token = await accessToken(sa, fetcher);
  } catch (e) {
    log.warn("fcm.auth_failed", { error: e instanceof Error ? e.message : String(e) });
    return { delivered: 0, error: "Firebase authentication failed" };
  }
  let delivered = 0;
  let lastError: string | undefined;
  for (const d of devices) {
    const message = {
      token: d.token,
      notification: { title: payload.title.slice(0, 200), body: (payload.body ?? "").slice(0, 1000) },
      data: { url: payload.url && payload.url.startsWith("/") ? payload.url : "/" },
      android: { priority: "HIGH", ttl: "86400s", notification: { channel_id: "orbit-updates", icon: "ic_stat_orbit", color: "#FFB020" } },
    };
    try {
      const res = await fetcher(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        delivered++;
        continue;
      }
      const err = (await res.json().catch(() => ({}))) as { error?: { status?: string; details?: { errorCode?: string }[] } };
      const code = err.error?.details?.find((x) => x.errorCode)?.errorCode ?? err.error?.status;
      if (res.status === 404 || code === "UNREGISTERED" || (res.status === 400 && code === "INVALID_ARGUMENT")) {
        await db.deviceToken.delete({ where: { id: d.id } }).catch(() => undefined);
      }
      lastError = `FCM responded ${res.status}${code ? ` ${code}` : ""}`;
      log.warn("fcm.send_failed", { status: res.status, code });
    } catch (e) {
      lastError = "FCM did not respond";
      log.warn("fcm.send_error", { error: e instanceof Error ? e.message : String(e) });
    }
  }
  return delivered > 0 ? { delivered } : { delivered, error: lastError };
}
