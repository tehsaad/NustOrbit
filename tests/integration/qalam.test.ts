import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { getCredential, putCredential } from "@/server/integrations/credentials";
import { runSync } from "@/server/integrations/sync";
import { QalamClient } from "@/server/integrations/providers/qalam-client";
import { itemWeights, perCreditPoints, syncQalam } from "@/server/integrations/providers/qalam-sync";
import { makeUser } from "./helpers";

const page = (name: string) => readFileSync(path.join(__dirname, "../fixtures/qalam", name), "utf8");

type FakeOpts = { password?: string; feedback?: boolean; minSession?: () => number };

/** A stand-in for qalam.nust.edu.pk built from the synthetic fixture pages. */
function fakeQalam(opts: FakeOpts = {}) {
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
    const pages: Record<string, string> = {
      "/student/dashboard": "dashboard.html",
      "/student/class/schedule": "schedule.html",
      "/student/results/": "results.html",
      "/student/course/attendance/9101": "attendance.html",
      "/student/course/gradebook/9101": "gradebook.html",
      "/student/course/attendance/9102": "attendance.html",
      "/student/course/gradebook/9102": "gradebook.html",
    };
    const file = pages[url.pathname];
    return file ? html(page(file)) : html("<html><body>Not found</body></html>", 404);
  }) as unknown as typeof fetch;
  return { fetcher, log, logins: () => logins };
}

async function connect(label: string, password = "right") {
  const userId = await makeUser(label);
  const conn = await db.integrationConnection.create({ data: { userId, provider: "qalam", status: "CONNECTED" } });
  await putCredential(conn.id, "qalam_login", JSON.stringify({ username: "student", password }));
  return { userId, conn };
}

describe("Qalam client", () => {
  it("signs in with the CSRF login form and sends the password only to /web/login", async () => {
    const q = fakeQalam();
    const c = new QalamClient(q.fetcher);
    await c.login("student", "right");
    expect(c.cookieHeader()).toBe("session_id=auth1");
    const withPassword = q.log.filter((r) => r.body?.includes("password="));
    expect(withPassword.map((r) => r.path)).toEqual(["/web/login"]);
    expect(await c.page("/student/dashboard")).toContain("Data Structures");
  });

  it("reports wrong credentials as an auth error", async () => {
    const c = new QalamClient(fakeQalam().fetcher);
    await expect(c.login("student", "wrong")).rejects.toThrow(/rejected the username or password/);
  });

  it("refuses to follow redirects off the allowed paths", async () => {
    const fetcher = (async () => new Response(null, { status: 302, headers: { location: "https://evil.example.com/" } })) as unknown as typeof fetch;
    await expect(new QalamClient(fetcher, "session_id=x").page("/student/dashboard")).rejects.toThrow(/unexpected page/);
  });

  it("asks the student to complete pending feedback instead of touching it", async () => {
    const c = new QalamClient(fakeQalam({ feedback: true }).fetcher);
    await expect(c.login("student", "right")).rejects.toThrow(/pending course feedback/);
  });
});

describe("Qalam sync", () => {
  it("imports courses, attendance, marks, timetable and results, idempotently", async () => {
    const q = fakeQalam();
    const { userId, conn } = await connect("qalam-sync");
    const first = await syncQalam(conn, q.fetcher);
    const second = await syncQalam(conn, q.fetcher);
    expect(second.created).toBe(0);
    expect(first.created).toBeGreaterThan(0);

    const courses = await db.course.findMany({ where: { userId, archived: false }, orderBy: { code: "asc" } });
    expect(courses.map((c) => [c.code, c.name, c.creditHours, c.source])).toEqual([
      ["CS-212", "Data Structures & Algorithms", 4, "QALAM"],
      ["MATH-121", "Linear Algebra", 3, "QALAM"],
    ]);
    const cs = courses[0];

    const att = await db.attendanceRecord.findMany({ where: { userId, courseId: cs.id }, orderBy: { date: "asc" } });
    expect(att.map((a) => a.status)).toEqual(["PRESENT", "ABSENT", "PRESENT", "PRESENT"]);
    expect(att.every((a) => a.source === "QALAM")).toBe(true);

    const marks = await db.assessment.findMany({ where: { userId, courseId: cs.id }, orderBy: { title: "asc" } });
    const quiz1 = marks.find((m) => m.title === "Quiz 1")!;
    expect(quiz1).toMatchObject({ obtainedMarks: 8, maxMarks: 10, classAverage: 6.5, classAverageSrc: "QALAM", category: "QUIZ" });
    // Unmarked placeholder (0 with 0 class average) is stored as not yet graded.
    expect(marks.find((m) => m.title === "Quiz 3")!.obtainedMarks).toBeNull();
    expect(marks.find((m) => m.title === "Lab 1 (Lab)")!.category).toBe("LAB");

    const tt = await db.timetableEntry.findMany({ where: { userId }, orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] });
    const codeOf = new Map(courses.map((c) => [c.id, c.code]));
    expect(tt.map((t) => [t.dayOfWeek, t.startTime, t.kind, codeOf.get(t.courseId ?? "")])).toEqual([
      [1, "09:00", "LECTURE", "CS-212"],
      [1, "14:00", "LAB", "CS-212"],
      [3, "11:00", "LECTURE", "MATH-121"],
    ]);

    const grades = await db.grade.findMany({ where: { userId }, include: { course: true }, orderBy: { term: "asc" } });
    expect(grades).toHaveLength(3);
    // "Grade Pts" were quality points (16 for a 4-credit A); the SGPA check converts them to per-credit points.
    expect(grades.find((g) => g.course.name === "Programming Fundamentals")).toMatchObject({ letter: "A", gradePoints: 4, term: "Fall 2025" });
    expect(grades.find((g) => g.course.name === "Calculus & Analytical Geometry")).toMatchObject({ letter: "B", gradePoints: 3 });
    // Past-term courses are archived so they don't clutter the current semester.
    expect(grades.every((g) => g.course.archived)).toBe(true);
  });

  it("merges with an existing course instead of duplicating it", async () => {
    const q = fakeQalam();
    const { userId, conn } = await connect("qalam-merge");
    const manual = await db.course.create({ data: { userId, name: "DSA", code: "CS-212", source: "MANUAL" } });
    await syncQalam(conn, q.fetcher);
    expect(await db.course.count({ where: { userId, code: "CS-212" } })).toBe(1);
    expect(await db.attendanceRecord.count({ where: { userId, courseId: manual.id } })).toBe(4);
    expect((await db.course.findUniqueOrThrow({ where: { id: manual.id } })).creditHours).toBe(4);
  });

  it("reuses the stored session and signs in again only when it has expired", async () => {
    let minSession = 1;
    const q = fakeQalam({ minSession: () => minSession });
    const { conn } = await connect("qalam-relogin");
    await syncQalam(conn, q.fetcher);
    expect(q.logins()).toBe(1);
    await syncQalam(conn, q.fetcher);
    expect(q.logins()).toBe(1);
    minSession = 2; // Qalam expired the first session
    await syncQalam(conn, q.fetcher);
    expect(q.logins()).toBe(2);
    expect((await getCredential(conn.id, "session_cookie"))!.value).toBe("session_id=auth2");
  });

  it("pauses with NEEDS_REAUTH when the stored password stops working", async () => {
    const q = fakeQalam({ password: "changed" });
    const { conn } = await connect("qalam-badpass");
    const r = await runSync(conn, "cron", (c) => syncQalam(c, q.fetcher));
    expect(r.status).toBe("FAILED");
    expect((await db.integrationConnection.findUniqueOrThrow({ where: { id: conn.id } })).status).toBe("NEEDS_REAUTH");
  });
});

describe("derived values", () => {
  it("uses equal item weights only when they reproduce Qalam's category total", () => {
    const cat = { component: "Lecture", name: "Quizzes", weightPct: 10, shownPct: 7, marks: [
      { title: "Q1", max: 10, obtained: 8, classAverage: 6, likelyUnmarked: false },
      { title: "Q2", max: 10, obtained: 6, classAverage: 6, likelyUnmarked: false },
      { title: "Q3", max: 10, obtained: 0, classAverage: 0, likelyUnmarked: true },
    ] };
    // 8/10×3.33 + 6/10×3.33 = 4.67 ≠ 7 shown → weights unknown (Qalam must weight differently, e.g. best-of)
    expect(itemWeights(cat)).toEqual([null, null, null]);
    const best2 = { ...cat, weightPct: 10, shownPct: 4.67 };
    expect(itemWeights(best2)).toEqual([3.333, 3.333, 3.333]);
  });

  it("reads grade points per credit using the SGPA as a check", () => {
    const quality = { term: "T", sgpa: 3.57, cgpa: null, courses: [{ course: "A", creditHours: 4, gradePoints: 16, grade: "A" }, { course: "B", creditHours: 3, gradePoints: 9, grade: "B" }] };
    expect(perCreditPoints(quality)).toEqual([4, 3]);
    const perCredit = { term: "T", sgpa: 3.29, cgpa: null, courses: [{ course: "A", creditHours: 4, gradePoints: 3.5, grade: "B+" }, { course: "B", creditHours: 3, gradePoints: 3, grade: "B" }] };
    expect(perCreditPoints(perCredit)).toEqual([3.5, 3]);
    // Without an SGPA, only values above 4 are treated as quality points.
    const noSgpa = { term: "T", sgpa: null, cgpa: null, courses: [{ course: "A", creditHours: 4, gradePoints: 14, grade: "B+" }, { course: "B", creditHours: 3, gradePoints: 3, grade: "B" }] };
    expect(perCreditPoints(noSgpa)).toEqual([3.5, 3]);
  });
});
