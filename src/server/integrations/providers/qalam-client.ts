import "server-only";
import { accountNameFromPage, csrfToken, loginError, pageState } from "@/domain/qalam-parse";
import { ProviderAuthError, ProviderConfigError, ProviderUnavailableError } from "../errors";

/**
 * Minimal Qalam portal client. Qalam is Odoo 17 with a server-rendered student
 * portal and no public student API, so Orbit signs in with the standard Odoo
 * login form (`/web/login`) exactly like a browser and reads `/student/*` pages.
 *
 * Safety rules:
 * - Only https://qalam.nust.edu.pk; redirects are followed by hand and never leave
 *   the origin or the allowlisted paths.
 * - The password is only ever POSTed to `/web/login`, never through a redirect.
 * - Bot challenges are reported, never bypassed.
 * - Pending QA feedback surveys are reported to the student, never opened or filled.
 */
export const QALAM_ORIGIN = "https://qalam.nust.edu.pk";
export const FEEDBACK_PATH = "/student/qa/feedback";
const ALLOWED_PATH = /^\/(?:web\/login|web\/session\/get_session_info|student(?:\/[A-Za-z0-9_/-]*)?)\/?$/;
const SESSION_INFO = "/web/session/get_session_info";
const MAX_BYTES = 4 * 1024 * 1024;
const UA = "Mozilla/5.0 (compatible; Orbit/1.0; +https://nustorbit.vercel.app) personal academic dashboard";

export class QalamFeedbackRequired extends ProviderConfigError {
  constructor() {
    super(`Qalam is blocking every page until you submit your pending course feedback. Complete it at ${QALAM_ORIGIN}${FEEDBACK_PATH}, then sync again.`);
  }
}

export class QalamSessionExpired extends Error {}

type Fetcher = typeof fetch;

export class QalamClient {
  private cookies = new Map<string, string>();

  constructor(
    private fetcher: Fetcher = fetch,
    cookieHeader?: string | null,
  ) {
    for (const part of (cookieHeader ?? "").split(";")) {
      const [k, ...v] = part.trim().split("=");
      if (k && v.length) this.cookies.set(k, v.join("="));
    }
  }

  /** Serialized cookies to persist the session between syncs. */
  cookieHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private absorb(res: Response) {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      const [pair, ...attrs] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /max-age=0/i.test(a) || (/expires=/i.test(a) && Date.parse(a.split("=")[1]) < Date.now()));
      if (!value || expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  private async raw(method: "GET" | "POST", path: string, body?: URLSearchParams): Promise<{ status: number; location: string | null; html: string }> {
    const url = new URL(path, QALAM_ORIGIN);
    if (url.origin !== QALAM_ORIGIN || !ALLOWED_PATH.test(url.pathname)) throw new ProviderConfigError("Qalam redirected to an unexpected page; sync stopped.");
    let res: Response;
    try {
      res = await this.fetcher(url, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(20_000),
        headers: {
          "User-Agent": UA,
          Accept: "text/html,application/xhtml+xml",
          ...(this.cookies.size ? { Cookie: this.cookieHeader() } : {}),
          ...(body ? { "Content-Type": "application/x-www-form-urlencoded", Origin: QALAM_ORIGIN, Referer: `${QALAM_ORIGIN}/web/login` } : {}),
        },
        body: body?.toString(),
      });
    } catch {
      throw new ProviderUnavailableError("Qalam did not respond. It will be retried on the next sync.");
    }
    this.absorb(res);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) throw new ProviderUnavailableError("Qalam returned an unexpectedly large page.");
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) throw new ProviderUnavailableError("Qalam returned an unexpectedly large page.");
    return { status: res.status, location: res.headers.get("location"), html: new TextDecoder().decode(buf) };
  }

  /** GET a student page, following same-origin redirects. Throws QalamSessionExpired on a login redirect. */
  async page(path: string): Promise<string> {
    let current = path;
    for (let hop = 0; hop < 6; hop++) {
      const r = await this.raw("GET", current);
      if (r.status >= 300 && r.status < 400 && r.location) {
        const next = new URL(r.location, QALAM_ORIGIN);
        if (next.pathname.replace(/\/$/, "") === FEEDBACK_PATH) throw new QalamFeedbackRequired();
        if (next.pathname === "/web/login") throw new QalamSessionExpired();
        current = next.pathname + next.search;
        continue;
      }
      this.check(r.status, r.html);
      if (pageState(r.html) === "login") throw new QalamSessionExpired();
      return r.html;
    }
    throw new ProviderUnavailableError("Qalam redirected too many times.");
  }

  private check(status: number, html: string) {
    const state = pageState(html);
    if (state === "challenge" || state === "blocked") {
      throw new ProviderUnavailableError("Qalam showed a bot check to Orbit's server, so it couldn't sign in. Orbit does not bypass these checks; it will retry on the next sync.");
    }
    if (status === 401) throw new QalamSessionExpired();
    if (status === 429) throw new ProviderUnavailableError("Qalam is rate-limiting requests. It will be retried later.");
    if (status >= 500) throw new ProviderUnavailableError(`Qalam returned HTTP ${status}.`);
    if (status >= 400) throw new ProviderUnavailableError(`Qalam refused the request (HTTP ${status}).`);
  }

  /**
   * The signed-in student's name. Odoo answers /web/session/get_session_info
   * for any logged-in session with the user's own name; if that isn't
   * available, the dashboard's account menu is read instead. Null if neither works.
   */
  async accountName(dashboardHtml?: string): Promise<string | null> {
    try {
      const url = new URL(SESSION_INFO, QALAM_ORIGIN);
      const res = await this.fetcher(url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
        headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json", Origin: QALAM_ORIGIN, ...(this.cookies.size ? { Cookie: this.cookieHeader() } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: {} }),
      });
      this.absorb(res);
      if (res.ok && (res.headers.get("content-type") ?? "").includes("json")) {
        const json = (await res.json()) as { result?: { name?: unknown; partner_display_name?: unknown } };
        const name = json.result?.name ?? json.result?.partner_display_name;
        if (typeof name === "string" && name.trim()) return name.trim();
      }
    } catch {
      // Fall through to the dashboard.
    }
    return dashboardHtml ? accountNameFromPage(dashboardHtml) : null;
  }

  /** Signs in with the Odoo login form. Wrong credentials → ProviderAuthError. */
  async login(username: string, password: string): Promise<void> {
    this.cookies.clear();
    const form = await this.raw("GET", "/web/login");
    this.check(form.status, form.html);
    const token = csrfToken(form.html);
    if (!token) throw new ProviderUnavailableError("The Qalam login page has changed (no CSRF token). Sync is paused until Orbit is updated.");
    const body = new URLSearchParams({ csrf_token: token, login: username, password, redirect: "/student/dashboard" });
    const r = await this.raw("POST", "/web/login", body);
    if (r.status >= 300 && r.status < 400 && r.location) {
      const next = new URL(r.location, QALAM_ORIGIN);
      if (next.pathname === "/web/login") throw new ProviderAuthError("Qalam rejected the username or password.");
      if (next.pathname.replace(/\/$/, "") === FEEDBACK_PATH) throw new QalamFeedbackRequired();
      return;
    }
    this.check(r.status, r.html);
    if (pageState(r.html) === "login") {
      const msg = loginError(r.html);
      throw new ProviderAuthError(msg && /wrong|invalid|incorrect/i.test(msg) ? "Qalam rejected the username or password." : msg ? `Qalam: ${msg}` : "Qalam rejected the username or password.");
    }
  }
}
