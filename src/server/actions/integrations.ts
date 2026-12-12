"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { recordAudit } from "@/server/audit";
import { googleConfigured } from "@/server/env";
import type { ActionResult } from "@/lib/action-result";
import { putCredential, deleteCredentials } from "@/server/integrations/credentials";
import { runSync } from "@/server/integrations/sync";
import { SYNC_HANDLERS } from "@/server/integrations/handlers";
import { getProvider } from "@/server/integrations/registry";
import { EXTENSION_SYNC_HINT, exchangeMoodleToken, extensionOnly, lmsAllowedHosts, lmsBaseUrl } from "@/server/integrations/providers/lms";
import { QalamClient } from "@/server/integrations/providers/qalam-client";
import { beginGoogleAuth, pushDeadlinesToGoogle, pushEventToGoogle, revokeGoogle } from "@/server/integrations/providers/google";
import { describeError } from "@/server/integrations/errors";
import { sendPush } from "@/server/notify/channels";
import { setDataConsent } from "@/server/consent";

function finish(message: string): ActionResult {
  revalidatePath("/", "layout");
  return { ok: true, message };
}

async function connectionFor(userId: string, provider: string) {
  return db.integrationConnection.upsert({ where: { userId_provider: { userId, provider } }, create: { userId, provider }, update: {} });
}

// ── LMS ──────────────────────────────────────────────────

export async function connectLmsFeed(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const url = z.string().trim().url().max(2000).safeParse(fd.get("url"));
  if (!url.success) return { ok: false, error: "Paste the full calendar export link.", fieldErrors: { url: ["Invalid URL"] } };
  const parsed = new URL(url.data);
  if (parsed.protocol !== "https:" || !lmsAllowedHosts().includes(parsed.hostname.toLowerCase())) {
    return { ok: false, error: `The link must start with https://${lmsAllowedHosts()[0]}/`, fieldErrors: { url: ["Wrong host"] } };
  }
  const conn = await connectionFor(user.id, "lms");
  await putCredential(conn.id, "ical_url", url.data);
  const updated = await db.integrationConnection.update({
    where: { id: conn.id },
    data: { status: "CONNECTED", accountLabel: "Calendar export link", grantedScopes: ["calendar-export"], lastError: null, config: { method: "ical_url" } },
  });
  await recordAudit({ userId: user.id, action: "integration.connected", targetType: "integration", targetId: "lms", metadata: { method: "ical_url" } });
  const r = await runSync(updated, "connect", SYNC_HANDLERS.lms);
  revalidatePath("/", "layout");
  if (r.status === "FAILED") return { ok: false, error: `Saved, but the first sync failed: ${r.error}` };
  return { ok: true, message: `LMS connected. ${"created" in r ? r.created : 0} new items imported.` };
}

export async function connectLmsToken(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const token = z.string().trim().regex(/^[a-f0-9]{32}$/i, "Moodle tokens are 32 hexadecimal characters").safeParse(fd.get("token"));
  if (!token.success) return { ok: false, error: token.error.issues[0].message, fieldErrors: { token: [token.error.issues[0].message] } };
  const conn = await connectionFor(user.id, "lms");
  await putCredential(conn.id, "api_token", token.data);
  const updated = await db.integrationConnection.update({
    where: { id: conn.id },
    data: { status: "CONNECTED", accountLabel: "Web-service token", grantedScopes: ["moodle_mobile_app"], lastError: null, config: { method: "api_token" } },
  });
  await recordAudit({ userId: user.id, action: "integration.connected", targetType: "integration", targetId: "lms", metadata: { method: "api_token" } });
  const r = await runSync(updated, "connect", SYNC_HANDLERS.lms);
  revalidatePath("/", "layout");
  if (r.status === "FAILED") return { ok: false, error: `Token saved, but the LMS rejected it or failed: ${r.error}` };
  return { ok: true, message: "LMS web-service token verified and synced." };
}

/**
 * Connects the LMS with a NUST username + password via Moodle's official
 * `login/token.php`. The password is used once to obtain a web-service token,
 * then dropped — only the encrypted token is stored. Never logged.
 */
export async function connectLmsLogin(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = z
    .object({ username: z.string().trim().min(1, "Enter your LMS username").max(150), password: z.string().min(1, "Enter your LMS password").max(256) })
    .safeParse({ username: fd.get("username"), password: fd.get("password") });
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[String(i.path[0])] ??= []).push(i.message);
    return { ok: false, error: "Enter your LMS username and password.", fieldErrors };
  }
  let token: string;
  try {
    token = await exchangeMoodleToken(lmsBaseUrl(), parsed.data.username, parsed.data.password);
  } catch (e) {
    // describeError never includes the password; the exchange function doesn't put it in messages.
    return { ok: false, error: describeError(e) };
  }
  const conn = await connectionFor(user.id, "lms");
  await putCredential(conn.id, "api_token", token);
  const updated = await db.integrationConnection.update({
    where: { id: conn.id },
    // Store the username as a label only (useful for "signed in as"); never the password.
    data: { status: "CONNECTED", accountLabel: parsed.data.username, grantedScopes: ["moodle_mobile_app"], lastError: null, lastSuccessAt: null, config: { method: "password_login" } },
  });
  await recordAudit({ userId: user.id, action: "integration.connected", targetType: "integration", targetId: "lms", metadata: { method: "password_login" } });
  const r = await runSync(updated, "connect", SYNC_HANDLERS.lms);
  revalidatePath("/", "layout");
  if (r.status === "FAILED") return { ok: false, error: `Signed in, but the first sync failed: ${r.error}` };
  return { ok: true, message: `LMS connected as ${parsed.data.username}. ${"created" in r ? r.created : 0} items imported.` };
}

/**
 * Connects Qalam with the student's NUST username + password. Qalam has no token
 * flow, so (with the student's explicit consent in the dialog) the login is kept
 * encrypted in the credential vault and used to sign in again when the Qalam
 * session expires. The password is verified once here, never logged or returned.
 */
export async function connectQalamLogin(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = z
    .object({
      username: z.string().trim().min(1, "Enter your Qalam username").max(150),
      password: z.string().min(1, "Enter your Qalam password").max(256),
      consent: z.literal("on", { message: "Confirm that Orbit may store your login" }),
    })
    .safeParse({ username: fd.get("username"), password: fd.get("password"), consent: fd.get("consent") });
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[String(i.path[0])] ??= []).push(i.message);
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
  }
  const client = new QalamClient();
  try {
    await client.login(parsed.data.username, parsed.data.password);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  const conn = await connectionFor(user.id, "qalam");
  await putCredential(conn.id, "qalam_login", JSON.stringify({ username: parsed.data.username, password: parsed.data.password }));
  await putCredential(conn.id, "session_cookie", client.cookieHeader());
  const updated = await db.integrationConnection.update({
    where: { id: conn.id },
    data: { status: "CONNECTED", accountLabel: parsed.data.username, grantedScopes: ["student-portal"], lastError: null, lastSuccessAt: null, config: { method: "password_login" } },
  });
  await recordAudit({ userId: user.id, action: "integration.connected", targetType: "integration", targetId: "qalam", metadata: { method: "password_login" } });
  // Ticking the box in this dialog is the student's permission to keep their records.
  await setDataConsent(user.id, true);
  const r = await runSync(updated, "connect", SYNC_HANDLERS.qalam);
  revalidatePath("/", "layout");
  if (r.status === "FAILED") return { ok: false, error: `Signed in, but the first sync failed: ${r.error}` };
  const partial = r.status === "PARTIAL" ? " Some pages couldn't be read; see sync history." : "";
  return { ok: true, message: `Qalam connected as ${parsed.data.username}. ${"created" in r ? r.created : 0} items imported.${partial}` };
}

export async function startGoogleConnect(fd: FormData): Promise<void> {
  const user = await requireUser();
  const provider = z.enum(["gmail", "google-calendar"]).parse(fd.get("provider"));
  if (!googleConfigured()) redirect(`/integrations?error=${encodeURIComponent("Google OAuth is not configured on this deployment.")}`);
  const url = await beginGoogleAuth(user.id, provider);
  redirect(url);
}

export async function pushEventToGoogleAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const conn = await db.integrationConnection.findUnique({ where: { userId_provider: { userId: user.id, provider: "google-calendar" } } });
  if (!conn || conn.status !== "CONNECTED") return { ok: false, error: "Connect Google Calendar first." };
  try {
    await pushEventToGoogle(conn, String(fd.get("id") ?? ""));
    await recordAudit({ userId: user.id, action: "calendar.pushed_to_google", targetType: "event", targetId: String(fd.get("id")) });
    return finish("Event saved to Google Calendar");
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

/** Turns on (and runs now) or off copying deadlines, quizzes and tasks into Google Calendar with reminders. */
export async function setGoogleDeadlines(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const on = fd.get("on") === "true";
  const conn = await db.integrationConnection.findUnique({ where: { userId_provider: { userId: user.id, provider: "google-calendar" } } });
  if (!conn || conn.status !== "CONNECTED") return { ok: false, error: "Connect Google Calendar first." };
  const config = { ...((conn.config as Record<string, unknown> | null) ?? {}), pushDeadlines: on };
  const updated = await db.integrationConnection.update({ where: { id: conn.id }, data: { config } });
  await recordAudit({ userId: user.id, action: on ? "calendar.deadlines_on" : "calendar.deadlines_off", targetType: "integration", targetId: "google-calendar" });
  if (!on) return finish("Orbit will stop adding deadlines to Google Calendar. Events already there stay.");
  try {
    const r = await pushDeadlinesToGoogle(updated);
    return finish(`Google Calendar updated: ${r.created} added, ${r.updated} changed, ${r.removed} removed. Google will remind you 2 days and 1 hour before each.`);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

// ── Common ───────────────────────────────────────────────

export async function syncNow(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const provider = String(fd.get("provider") ?? "");
  const handler = SYNC_HANDLERS[provider];
  if (!handler) return { ok: false, error: "This integration does not sync." };
  const conn = await db.integrationConnection.findUnique({ where: { userId_provider: { userId: user.id, provider } } });
  if (!conn) return { ok: false, error: "Not connected." };
  if (conn.status === "NEEDS_REAUTH") return { ok: false, error: "Reconnect this integration first." };
  if (extensionOnly(conn)) return { ok: false, error: EXTENSION_SYNC_HINT };
  const r = await runSync(conn, "manual", handler);
  revalidatePath("/", "layout");
  if (r.status === "SKIPPED" || r.status === "FAILED") return { ok: false, error: r.error };
  return { ok: true, message: `Synced: ${r.created} new, ${r.updated} updated.` };
}

export async function disconnectIntegration(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const provider = String(fd.get("provider") ?? "");
  if (!getProvider(provider)) return { ok: false, error: "Unknown integration." };
  const purge = fd.get("purge") === "on";
  const conn = await db.integrationConnection.findUnique({ where: { userId_provider: { userId: user.id, provider } } });
  if (!conn) return { ok: false, error: "Not connected." };
  if (provider === "gmail" || provider === "google-calendar") await revokeGoogle(conn);
  else await deleteCredentials(conn.id);
  await db.integrationConnection.update({ where: { id: conn.id }, data: { status: "DISCONNECTED", grantedScopes: [], lastError: null, syncLockedUntil: null } });
  if (purge) {
    const sources = (provider === "lms" ? ["LMS"] : provider === "google-calendar" ? ["GOOGLE_CALENDAR"] : provider === "qalam" ? ["QALAM", "IMPORT"] : []) as ("LMS" | "GOOGLE_CALENDAR" | "QALAM" | "IMPORT")[];
    if (sources.length) {
      const source = { in: sources };
      await db.$transaction([
        db.calendarEvent.deleteMany({ where: { userId: user.id, source } }),
        db.assignment.deleteMany({ where: { userId: user.id, source } }),
        db.assessment.deleteMany({ where: { userId: user.id, source } }),
        db.attendanceRecord.deleteMany({ where: { userId: user.id, source } }),
        db.timetableEntry.deleteMany({ where: { userId: user.id, source } }),
        db.grade.deleteMany({ where: { userId: user.id, source } }),
        db.classSession.deleteMany({ where: { userId: user.id, source } }),
        db.notice.deleteMany({ where: { userId: user.id, source } }),
        db.invoice.deleteMany({ where: { userId: user.id, source } }),
        db.courseWeightage.deleteMany({ where: { userId: user.id, source } }),
        ...(provider === "qalam" ? [db.course.deleteMany({ where: { userId: user.id, source: "QALAM" } })] : []),
      ]);
    }
  }
  await recordAudit({ userId: user.id, action: "integration.disconnected", targetType: "integration", targetId: provider, metadata: { purge } });
  return finish(purge ? "Disconnected and imported data removed" : "Disconnected. Credentials deleted.");
}

export async function sendTestPush(_: ActionResult): Promise<ActionResult> {
  const user = await requireUser();
  const r = await sendPush(user.id, { title: "Orbit test notification", body: "Notifications are working on this device.", url: "/settings" });
  if (r.delivered === 0) return { ok: false, error: r.error ?? "Not delivered" };
  return { ok: true, message: `Sent to ${r.delivered} device${r.delivered === 1 ? "" : "s"}` };
}

