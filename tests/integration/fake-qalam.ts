import { readFileSync } from "node:fs";
import path from "node:path";

export const page = (name: string) => readFileSync(path.join(__dirname, "../fixtures/qalam", name), "utf8");

export type FakeOpts = { password?: string; feedback?: boolean; minSession?: () => number; override?: (path: string) => string | undefined };

/** A stand-in for qalam.nust.edu.pk built from the synthetic fixture pages. */
export function fakeQalam(opts: FakeOpts = {}) {
  const log: { method: string; path: string; body?: string; cookie?: string }[] = [];
  let logins = 0;
  const fetcher = (async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    const cookie = headers.get("cookie") ?? "";
    log.push({ method, path: url.pathname, body: init.body ? String(init.body) : undefined, cookie });
    if (url.origin !== "https://qalam.nust.edu.pk") throw new Error("unexpected host " + url.origin);
    const html = (body: string, status = 200, extra: Record<string, string> = {}) => new Response(body, { status, headers: { "content-type": "text/html", ...extra } });
    const redirect = (to: string, setCookie?: string) => {
      const h = new Headers({ location: to });
      if (setCookie) h.append("set-cookie", setCookie);
      return new Response(null, { status: 303, headers: h });
    };
    if (url.pathname === "/web/login" && method === "GET") return html(page("login.html"), 200, { "set-cookie": "session_id=anon; Path=/; HttpOnly" });
    if (url.pathname === "/web/login" && method === "POST") {
      const f = new URLSearchParams(String(init.body));
      if (f.get("csrf_token") !== "testcsrf123" || f.get("password") !== (opts.password ?? "right")) return html(page("login_error.html"));
      logins++;
      return redirect(opts.feedback ? "/student/qa/feedback" : "/student/dashboard", `session_id=auth${logins}; Path=/; HttpOnly`);
    }
    const sid = /session_id=auth(\d+)/.exec(cookie);
    const authed = !!sid && Number(sid[1]) >= (opts.minSession?.() ?? 1);
    if (!authed) return redirect(`/web/login?redirect=${encodeURIComponent(url.pathname)}`);
    if (opts.feedback) return redirect("/student/qa/feedback");
    if (url.pathname === "/web/session/get_session_info" && method === "POST") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, result: { uid: 7, name: "TEST STUDENT", username: "test.student" } }), { headers: { "content-type": "application/json" } });
    }
    const pages: Record<string, string> = {
      "/student/dashboard": "dashboard.html",
      "/student/class/schedule": "schedule.html",
      "/student/results/": "results.html",
      "/student/course/attendance/9101": "attendance.html",
      "/student/course/gradebook/9101": "gradebook.html",
      "/student/course/attendance/9102": "attendance.html",
      "/student/course/gradebook/9102": "gradebook.html",
      "/student/course/outline/9101": "outline.html",
      "/student/course/gradepoints/9101": "gradepoints.html",
      "/student/course/assessment/9101": "assessment.html",
      "/student/course/info/9101": "course_info.html",
      "/student/course/info/9102": "course_info_empty.html",
      "/student/course/outline/9102": "outline.html",
      "/student/course/gradepoints/9102": "gradepoints.html",
      "/student/course/assessment/9102": "assessment_empty.html",
      "/student/messinvoices": "invoices.html",
      "/student/notifications": "notifications.html",
      "/student/exam/datesheet": "datesheet.html",
      "/student/invoices": "invoices.html",
    };
    const custom = opts.override?.(url.pathname);
    if (custom) return html(custom);
    const file = pages[url.pathname];
    return file ? html(page(file)) : html("<html><body>Not found</body></html>", 404);
  }) as unknown as typeof fetch;
  return { fetcher, log, logins: () => logins };
}

