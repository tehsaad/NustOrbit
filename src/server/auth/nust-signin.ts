import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { db } from "@/server/db";
import { auth } from "./auth";
import { hashPassword } from "@/server/crypto/password";
import { recordAudit } from "@/server/audit";
import { log } from "@/server/log";
import { putCredential } from "@/server/integrations/credentials";
import { ProviderAuthError } from "@/server/integrations/errors";
import { QalamClient, QalamFeedbackRequired } from "@/server/integrations/providers/qalam-client";
import { exchangeMoodleToken, LMS_APP_LOGIN_OFF, lmsBaseUrl } from "@/server/integrations/providers/lms";
import { runSync } from "@/server/integrations/sync";
import { SYNC_HANDLERS } from "@/server/integrations/handlers";
import { cleanPersonName, nameFromLogin } from "@/domain/names";

/**
 * "Sign in with NUST": the student's NUST email/username and password are
 * checked against Qalam (the university's own login). On success Orbit
 *  1. finds or creates the Orbit account for that NUST login,
 *  2. keeps the login encrypted for background Qalam sync (explicit consent),
 *  3. tries the same credentials on the LMS (token only, password not kept for LMS),
 *  4. opens a normal Orbit session.
 * Any NUST student can sign in. Logins that don't look like NUST logins are
 * rejected before Qalam is contacted, and wrong passwords lock that login out
 * for 15 minutes, so Orbit can't be used to test passwords in bulk.
 */

export type NustSignInResult = { ok: true; twoFactor?: boolean; notice?: string } | { ok: false; error: string };

const GENERIC = "Incorrect NUST email or password.";
const WINDOW_MS = 15 * 60_000;

/**
 * Sign in with NUST is open to every NUST student: Qalam decides whether the
 * email and password are right. The owner can switch it off with
 * ORBIT_NUST_SIGNIN=off.
 */
export function nustSignInEnabled(): boolean {
  return (process.env.ORBIT_NUST_SIGNIN ?? "on").trim().toLowerCase() !== "off";
}

/**
 * Only things shaped like a NUST login are sent to Qalam: an email at a
 * Pakistani university domain (seecs.edu.pk, student.nust.edu.pk, ...) or a bare
 * username / CMS id. Anything else is rejected before Qalam is contacted.
 */
export function looksLikeNustLogin(login: string): boolean {
  const l = login.trim().toLowerCase();
  if (l.length < 3 || l.length > 120) return false;
  if (!l.includes("@")) return /^[a-z0-9][a-z0-9._-]*$/.test(l);
  return /^[a-z0-9][a-z0-9._%+-]*@([a-z0-9-]+\.)*edu\.pk$/.test(l);
}

/** Orbit's account email for a NUST login (logins without "@" get an internal address). */
export function orbitEmailFor(login: string): string {
  const l = login.trim().toLowerCase();
  return l.includes("@") ? l : `${l}@nust.login.invalid`;
}

/** Failed attempts are counted per login (hashed, so the audit log doesn't collect typed emails). */
const loginKey = (login: string) => createHash("sha256").update(`nust-login:${login}`).digest("hex").slice(0, 32);

/**
 * Brute-force protection. A login is locked for 15 minutes after 5 wrong
 * passwords, so one person's mistakes no longer lock out everyone on the same
 * network (campus Wi-Fi shares one address). A much looser per-network cap
 * still stops someone trying many different logins.
 */
async function lockedOut(login: string, ip: string | null): Promise<boolean> {
  const perLogin = Number(process.env.AUTH_SIGNIN_RATE_MAX ?? 5);
  const perNetwork = perLogin * 6;
  const since = new Date(Date.now() - WINDOW_MS);
  const base = { action: "auth.nust.failed", createdAt: { gte: since } };
  const [forLogin, forNetwork] = await Promise.all([
    db.auditEvent.count({ where: { ...base, metadata: { path: ["login"], equals: loginKey(login) } } }),
    ip ? db.auditEvent.count({ where: { ...base, ip } }) : Promise.resolve(0),
  ]);
  return forLogin >= perLogin || forNetwork >= perNetwork;
}

type Deps = {
  /** Opens the Orbit session (sets cookies); returns null when the password doesn't match. */
  openSession: (email: string, password: string, remember: boolean, headers: Headers) => Promise<{ twoFactorRedirect?: boolean } | null>;
  /** Runs work after the response is sent. */
  schedule: (task: () => Promise<void>) => void;
  fetcher?: typeof fetch;
};

const defaultDeps: Deps = {
  openSession: async (email, password, remember, headers) => {
    const r = await auth.api.signInEmail({ body: { email, password, rememberMe: remember }, headers }).catch(() => null);
    if (!r) return null;
    return "twoFactorRedirect" in r && r.twoFactorRedirect ? { twoFactorRedirect: true } : {};
  },
  schedule: (task) => after(task),
};

export async function signInWithNust(input: { login: string; password: string; remember: boolean; headers: Headers }, overrides: Partial<Deps> = {}): Promise<NustSignInResult> {
  const deps = { ...defaultDeps, ...overrides };
  const ip = input.headers.get("x-vercel-forwarded-for") ?? input.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? input.headers.get("x-real-ip") ?? null;
  const userAgent = input.headers.get("user-agent");
  const login = input.login.trim().toLowerCase();
  const fail = async (reason: string, error = GENERIC): Promise<NustSignInResult> => {
    await recordAudit({ action: "auth.nust.failed", ip, userAgent, metadata: { reason, login: loginKey(login) } });
    return { ok: false, error };
  };

  if (!nustSignInEnabled()) return { ok: false, error: "Sign in with NUST is switched off on this Orbit right now." };
  if (await lockedOut(login, ip)) return { ok: false, error: "Too many wrong passwords for this login. Wait 15 minutes, or check your password on qalam.nust.edu.pk." };
  // Never contact Qalam with something that isn't a NUST login.
  if (!looksLikeNustLogin(login)) return fail("not_nust_login", "Use your NUST email (for example name.bscs26seecs@seecs.edu.pk) and your Qalam password.");

  const email = orbitEmailFor(login);
  const qalam = new QalamClient(deps.fetcher);
  let notice: string | undefined;
  let verifiedByQalam = false;
  try {
    await qalam.login(login, input.password);
    verifiedByQalam = true;
  } catch (e) {
    if (e instanceof QalamFeedbackRequired) {
      // Credentials were accepted; Qalam just wants pending feedback first.
      verifiedByQalam = true;
      notice = "Qalam is waiting for your course feedback, so Qalam sync is paused until you submit it on qalam.nust.edu.pk.";
    } else if (e instanceof ProviderAuthError) {
      return fail("qalam_rejected");
    } else {
      // Qalam is down: fall back to the password Orbit verified with Qalam last time.
      log.warn("nust_signin.qalam_unavailable", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!verifiedByQalam && !existing) return { ok: false, error: "Qalam isn't responding right now, so your NUST login can't be checked. Try again in a few minutes." };

  let userId = existing?.id;
  // The name Qalam shows for the student ("Saad Rizwan"), rather than one guessed from the login.
  const qalamName = verifiedByQalam && !notice ? cleanPersonName(await qalam.accountName().catch(() => null)) : null;
  if (verifiedByQalam) {
    const passwordHash = await hashPassword(input.password);
    userId = await db.$transaction(async (tx) => {
      let id = existing?.id;
      if (!id) {
        id = randomUUID();
        const name = qalamName ?? nameFromLogin(login);
        await tx.user.create({ data: { id, name, email, emailVerified: true } });
        await tx.userPreference.create({ data: { userId: id, timezone: process.env.ORBIT_TIMEZONE ?? "Asia/Karachi" } });
        await tx.auditEvent.create({ data: { userId: id, action: "auth.nust.account_created", ip, userAgent } });
      } else if (qalamName) {
        await tx.user.updateMany({ where: { id, NOT: { name: qalamName } }, data: { name: qalamName } });
      }
      // Keep Orbit's own password in step with NUST's, so sign-in still works while Qalam is down.
      const cred = await tx.account.findFirst({ where: { userId: id, providerId: "credential" }, select: { id: true } });
      if (cred) await tx.account.update({ where: { id: cred.id }, data: { password: passwordHash } });
      else await tx.account.create({ data: { id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: passwordHash } });
      return id;
    });

    // Background Qalam sync with the login the student just consented to store.
    const conn = await db.integrationConnection.upsert({ where: { userId_provider: { userId, provider: "qalam" } }, create: { userId, provider: "qalam" }, update: {} });
    await putCredential(conn.id, "qalam_login", JSON.stringify({ username: login, password: input.password }));
    await putCredential(conn.id, "session_cookie", qalam.cookieHeader());
    const wasConnected = conn.status === "CONNECTED" || conn.status === "ERROR" || conn.status === "NEEDS_REAUTH";
    await db.integrationConnection.update({
      where: { id: conn.id },
      data: {
        status: notice ? "ERROR" : "CONNECTED",
        accountLabel: login,
        grantedScopes: ["student-portal"],
        lastError: notice ?? null,
        config: { method: "nust_signin" },
        // A fresh connection starts a new "What's new" baseline.
        ...(wasConnected ? {} : { lastSuccessAt: null }),
      },
    });
  }

  // Open the Orbit session (Better Auth verifies the hash just stored, or the previous one if Qalam was down).
  const res = await deps.openSession(email, input.password, input.remember, input.headers);
  if (!res) return fail(verifiedByQalam ? "session_failed" : "fallback_password_mismatch");
  await recordAudit({ userId, action: "auth.nust.signin", ip, userAgent, metadata: { verifiedByQalam } });

  if (verifiedByQalam && userId) {
    const uid = userId;
    const password = input.password;
    deps.schedule(async () => {
      await connectLmsWithNust(uid, login, password).catch((error) => log.warn("nust_signin.lms_failed", { error: error instanceof Error ? error.message : String(error) }));
      const conn = await db.integrationConnection.findUnique({ where: { userId_provider: { userId: uid, provider: "qalam" } } });
      if (conn && conn.status === "CONNECTED" && (!conn.lastSyncAt || Date.now() - conn.lastSyncAt.getTime() > 10 * 60_000)) {
        await runSync(conn, "connect", SYNC_HANDLERS.qalam);
      }
    });
  }
  if (res.twoFactorRedirect) return { ok: true, twoFactor: true, notice };
  return { ok: true, notice };
}

/**
 * Tries the NUST credentials on the LMS (Moodle token exchange) unless the LMS is
 * already connected. The LMS username may be the full email or its local part.
 */
export async function connectLmsWithNust(userId: string, login: string, password: string): Promise<boolean> {
  const conn = await db.integrationConnection.findUnique({ where: { userId_provider: { userId, provider: "lms" } } });
  if (conn && conn.status === "CONNECTED") return true;
  const candidates = [...new Set([login, login.split("@")[0]])];
  let lastError: string | null = null;
  for (const username of candidates) {
    try {
      const token = await exchangeMoodleToken(lmsBaseUrl(), username, password);
      const c = await db.integrationConnection.upsert({ where: { userId_provider: { userId, provider: "lms" } }, create: { userId, provider: "lms" }, update: {} });
      await putCredential(c.id, "api_token", token);
      const updated = await db.integrationConnection.update({
        where: { id: c.id },
        data: { status: "CONNECTED", accountLabel: username, grantedScopes: ["moodle_mobile_app"], lastError: null, lastSuccessAt: null, config: { method: "nust_signin" } },
      });
      await recordAudit({ userId, action: "integration.connected", targetType: "integration", targetId: "lms", metadata: { method: "nust_signin" } });
      await runSync(updated, "connect", SYNC_HANDLERS.lms);
      return true;
    } catch (e) {
      if (e instanceof ProviderAuthError || (e instanceof Error && /invalid login|invalidlogin|credentials/i.test(e.message))) continue;
      lastError = e instanceof Error && e.message === LMS_APP_LOGIN_OFF ? LMS_APP_LOGIN_OFF : `The LMS couldn't be connected automatically: ${e instanceof Error ? e.message : "unknown error"}`;
      break;
    }
  }
  // Leave a visible reason on the LMS card instead of failing silently.
  await db.integrationConnection.upsert({
    where: { userId_provider: { userId, provider: "lms" } },
    create: { userId, provider: "lms", status: "DISCONNECTED", lastError: lastError ?? LMS_LOGIN_MISMATCH },
    update: { lastError: lastError ?? LMS_LOGIN_MISMATCH },
  });
  return false;
}

export const LMS_LOGIN_MISMATCH =
  "Your NUST email and password didn't work on the LMS, so assignments and submissions aren't syncing. Use Connect NUST account here with the username you type on lms.nust.edu.pk (it may differ from your email).";
