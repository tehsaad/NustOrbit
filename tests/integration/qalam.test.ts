import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { getCredential, putCredential } from "@/server/integrations/credentials";
import { runSync } from "@/server/integrations/sync";
import { QalamClient } from "@/server/integrations/providers/qalam-client";
import { itemWeights, perCreditPoints, syncQalam } from "@/server/integrations/providers/qalam-sync";
import { makeUser } from "./helpers";
import { fakeQalam, page } from "./fake-qalam";
import { classOccurrences } from "@/server/queries/schedule";
import { alertsText, courseInfoText, feesText, noticesText } from "@/server/mcp/tools";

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

describe("Qalam sync: weightages, dates, notices, fees and class changes", () => {
  it("stores official weightages and the outline", async () => {
    const q = fakeQalam();
    const { userId, conn } = await connect("qalam-weights");
    const counts = await syncQalam(conn, q.fetcher);
    expect(counts.warnings).toBeUndefined();
    const cs = await db.course.findFirstOrThrow({ where: { userId, code: "CS-212" }, include: { weightages: { orderBy: [{ component: "asc" }, { weightPct: "desc" }] } } });
    expect(cs.weightages.map((w) => [w.component, w.type, w.weightPct, w.rangeMinPct, w.rangeMaxPct, w.considerTop])).toEqual([
      ["Lab", "Lab Work", 70, 50, 70, null],
      ["Lab", "Lab Final", 30, 20, 30, null],
      ["Lecture", "Final Term", 50, 40, 50, null],
      ["Lecture", "Mid Term", 30, 25, 35, null],
      // "Consider Top" comes from the outline, the range from the grade points page.
      ["Lecture", "Quiz", 10, 10, 15, 3],
      ["Lecture", "Assignment", 10, 5, 10, null],
    ]);
    expect(cs.weightages[0].consideration).toBe("Average of All");
    const outline = cs.outline as { component: string; books: { title: string }[] }[];
    expect(outline[0].books.map((b) => b.title)).toEqual(["Example Algorithms Textbook"]);
    // Outline pages are not re-read on the next sync while the weightages are fresh.
    const before = q.log.filter((r) => r.path.startsWith("/student/course/outline/")).length;
    await syncQalam(conn, q.fetcher);
    expect(q.log.filter((r) => r.path.startsWith("/student/course/outline/")).length).toBe(before);
  });

  it("adds quiz and exam dates from the assessment list and the datesheet, not assignments", async () => {
    const q = fakeQalam();
    const { userId, conn } = await connect("qalam-dates");
    await syncQalam(conn, q.fetcher);
    const ev = await db.calendarEvent.findMany({ where: { userId, source: "QALAM" }, orderBy: { startsAt: "asc" }, include: { course: true } });
    expect(ev.map((e) => [e.title, e.kind, e.allDay, e.course?.code ?? null])).toEqual([
      ["Quiz 1", "QUIZ", false, "CS-212"],
      ["Quiz 2", "QUIZ", true, "CS-212"],
      ["Mid Term", "EXAM", false, "CS-212"],
      ["Final Term: Data Structures & Algorithms", "EXAM", false, "CS-212"],
      ["Final Term: Linear Algebra", "EXAM", false, "MATH-121"],
    ]);
    // 09:00 in Pakistan is 04:00 UTC.
    expect(ev[0].startsAt.toISOString()).toBe("2026-10-14T04:00:00.000Z");
    expect(ev[3]).toMatchObject({ location: "Hall A", readOnly: true });
    expect(ev[4].location).toBeNull();
  });

  it("stores notices and turns announced make-up and cancelled classes into timetable changes", async () => {
    const q = fakeQalam();
    const { userId, conn } = await connect("qalam-notices");
    await syncQalam(conn, q.fetcher);
    const notices = await db.notice.findMany({ where: { userId }, include: { course: true }, orderBy: { title: "asc" } });
    expect(notices.map((n) => [n.kind, n.title, n.course?.code ?? null])).toEqual([
      ["NOTIFICATION", "A new advisory session First Session has been scheduled", null],
      ["COURSE_ANNOUNCEMENT", "Class cancelled", "CS-212"],
      ["NOTIFICATION", "Linear Algebra make-up class", "MATH-121"],
      ["COURSE_ANNOUNCEMENT", "Make-up class", "CS-212"],
      ["COURSE_ANNOUNCEMENT", "Quiz 2 syllabus", "CS-212"],
    ]);
    const sessions = await db.classSession.findMany({ where: { userId }, include: { course: true }, orderBy: { startsAt: "asc" } });
    expect(sessions.map((x) => [x.status, x.course?.code, x.startsAt.toISOString(), x.endsAt.toISOString(), x.room])).toEqual([
      ["CANCELLED", "CS-212", "2026-10-19T04:00:00.000Z", "2026-10-19T04:50:00.000Z", "CR-12"],
      ["SCHEDULED", "CS-212", "2026-10-23T05:00:00.000Z", "2026-10-23T05:50:00.000Z", "CR-12"],
      ["SCHEDULED", "MATH-121", "2026-10-24T09:00:00.000Z", "2026-10-24T09:50:00.000Z", null],
    ]);
    // The week's timetable shows the cancellation and the make-up classes.
    const week = await classOccurrences(userId, new Date("2026-10-18T19:00:00Z"), new Date("2026-10-25T19:00:00Z"));
    expect(week.filter((o) => o.status === "CANCELLED").map((o) => o.startsAt.toISOString())).toEqual(["2026-10-19T04:00:00.000Z"]);
    expect(week.filter((o) => o.extra).map((o) => [o.title, o.room])).toEqual([
      ["CS-212 make-up class", "CR-12"],
      ["MATH-121 make-up class", undefined],
    ]);

    // When the teacher removes the announcement, the change goes too.
    const q2 = fakeQalam({ override: (p) => (p === "/student/course/info/9101" ? page("course_info_empty.html") : undefined) });
    await syncQalam(conn, q2.fetcher);
    expect(await db.notice.count({ where: { userId, kind: "COURSE_ANNOUNCEMENT" } })).toBe(0);
    expect((await db.classSession.findMany({ where: { userId } })).map((x) => x.status)).toEqual(["SCHEDULED"]);
  });

  it("stores fee and mess invoices", async () => {
    const q = fakeQalam();
    const { userId, conn } = await connect("qalam-fees");
    await syncQalam(conn, q.fetcher);
    const inv = await db.invoice.findMany({ where: { userId }, orderBy: [{ category: "asc" }, { challanId: "asc" }] });
    expect(inv.map((i) => [i.category, i.challanId, i.amount, i.state, i.statusText])).toEqual([
      ["FEE", "100200300", 185600, "PAID", "Paid"],
      ["FEE", "100200301", 139200, "UNPAID", "Unpaid"],
      ["MESS", "100200300", 185600, "PAID", "Paid"],
      ["MESS", "100200301", 139200, "UNPAID", "Unpaid"],
    ]);
    expect(inv[1].scholarshipPct).toBe(25);
  });

  it("announces new notices, class changes and invoices after the first sync", async () => {
    let extra = false;
    const notif = () =>
      page("notifications.html").replace(
        "</div></div></div></body>",
        `<div class="md-card"><div class="md-card-content"><h4><div class="uk-comment-meta">2026-12-10 09:00:00</div><b>Data Structures class cancelled</b></h4><div>CS-212 class on 2026-12-14 at 9:00 AM is cancelled.</div></div></div></div></div></div></body>`,
      );
    const q = fakeQalam({ override: (p) => (extra && p === "/student/notifications" ? notif() : undefined) });
    const { userId, conn } = await connect("qalam-activity");
    await runSync(conn, "cron", (c) => syncQalam(c, q.fetcher));
    expect(await db.activityEvent.count({ where: { userId } })).toBe(0);
    extra = true;
    const fresh = await db.integrationConnection.findUniqueOrThrow({ where: { id: conn.id } });
    await runSync(fresh, "cron", (c) => syncQalam(c, q.fetcher));
    const ev = await db.activityEvent.findMany({ where: { userId }, orderBy: { kind: "asc" } });
    expect(ev.map((e) => e.kind).sort()).toEqual(["CLASS_CHANGED", "NEW_NOTICE"]);
    expect(ev.find((e) => e.kind === "CLASS_CHANGED")!.title).toMatch(/^CS-212 · Class cancelled: Mon 14 Dec/);
  });
});

describe("Qalam data through the Claude connector", () => {
  it("answers weightages, notices, fees and make-up classes", async () => {
    const q = fakeQalam();
    const { userId, conn } = await connect("qalam-mcp");
    await syncQalam(conn, q.fetcher);
    const info = await courseInfoText(userId, { course: "CS-212", detail: "full" }, new Date("2026-10-10T00:00:00Z"));
    expect(info).toContain("Lecture weightages (Qalam): Final Term 50% (allowed 40–50%); Mid Term 30% (allowed 25–35%); Quiz 10% (allowed 10–15%), best 3 count");
    expect(info).toContain("Quiz on Qalam: Quiz 1, Wed 14 Oct, 09:00");
    expect(info).toContain("Lecture books: Example Algorithms Textbook by A. Author, B. Author, 4th ed.");
    expect(await noticesText(userId, { course: "CS-212" })).toContain("[CS-212] Make-up class: A make-up lecture will be held on 23-Oct-2026");
    const fees = await feesText(userId);
    expect(fees).toContain("2 unpaid invoices.");
    expect(fees).toContain("Fee 100200301 (Semester Fee), Spring 2027: Rs 139,200, due 20 Dec 2026, Unpaid, scholarship 25%");
    const alerts = await alertsText(userId, { hours: 48 }, new Date("2026-10-22T06:00:00Z"));
    expect(alerts).toContain("Make-up/rescheduled class: CS-212 make-up class (CS-212) Fri 23 Oct, 10:00, CR-12, as a Qalam notice said.");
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
