import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  attendance,
  componentName,
  csrfToken,
  dashboardCourses,
  gradebook,
  loginError,
  num,
  pageState,
  parseQalamDate,
  QalamPageError,
  results,
  timetable,
  to24h,
} from "@/domain/qalam-parse";

const page = (name: string) => readFileSync(path.join(__dirname, "../fixtures/qalam", name), "utf8");

describe("page state and login form", () => {
  it("detects login pages and reads the CSRF token", () => {
    expect(pageState(page("login.html"))).toBe("login");
    expect(csrfToken(page("login.html"))).toBe("testcsrf123");
    expect(loginError(page("login_error.html"))).toBe("Wrong login/password");
    expect(loginError(page("login.html"))).toBeNull();
  });
  it("detects content and Cloudflare pages", () => {
    expect(pageState(page("dashboard.html"))).toBe("content");
    expect(pageState("<html><head><title>Just a moment...</title></head></html>")).toBe("challenge");
    expect(pageState("<html><head><title>Attention Required! | Cloudflare</title></head><body>Sorry, you have been blocked</body></html>")).toBe("blocked");
  });
});

describe("helpers", () => {
  it("parses numbers without turning blanks into zero", () => {
    expect(num(" 81.25 % ")).toBe(81.25);
    expect(num("1,200")).toBe(1200);
    expect(num("-")).toBeNull();
    expect(num("")).toBeNull();
  });
  it("parses Qalam date and time formats", () => {
    expect(parseQalamDate("05-Oct-2026")).toEqual({ y: 2026, m: 10, d: 5 });
    expect(parseQalamDate("Mon, 05 Oct 2026")).toEqual({ y: 2026, m: 10, d: 5 });
    expect(parseQalamDate("October 5, 2026")).toEqual({ y: 2026, m: 10, d: 5 });
    expect(parseQalamDate("05/10/2026")).toEqual({ y: 2026, m: 10, d: 5 });
    expect(parseQalamDate("2026-10-05")).toEqual({ y: 2026, m: 10, d: 5 });
    expect(parseQalamDate("31/02/2026")).toBeNull();
    expect(to24h("2:30 PM")).toBe("14:30");
    expect(to24h("12:05 AM")).toBe("00:05");
    expect(to24h("9:00")).toBe("09:00");
  });
  it("names tab components", () => {
    expect(componentName("Deep Learning (CS-405-Fall-26-SEECS/BSE/2023F-A-Lab)")).toBe("Lab");
    expect(componentName("Lecture")).toBe("Lecture");
  });
});

describe("dashboard", () => {
  it("reads course cards with ids, codes, credits, instructors and term", () => {
    const c = dashboardCourses(page("dashboard.html"));
    expect(c).toHaveLength(2);
    expect(c[0]).toEqual({
      qalamId: "9101",
      name: "Data Structures & Algorithms",
      code: "CS-212",
      instructor: "Dr. Example One",
      creditHours: 4,
      attendancePct: 81.25,
      term: "Fall 2026",
    });
    expect(c[1]).toMatchObject({ qalamId: "9102", code: "MATH-121", creditHours: 3 });
  });
  it("fails loudly when the layout changes", () => {
    expect(() => dashboardCourses("<html><body>Welcome</body></html>")).toThrow(QalamPageError);
  });
});

describe("attendance", () => {
  it("reads per-component counts and per-class rows", () => {
    const a = attendance(page("attendance.html"));
    expect(a).toHaveLength(2);
    expect(a[0]).toMatchObject({ component: "Lecture", conducted: 4, attended: 3 });
    expect(a[0].rows).toEqual([
      { date: "05-Oct-2026", status: "PRESENT", time: undefined },
      { date: "07-Oct-2026", status: "ABSENT", time: undefined },
      { date: "12-Oct-2026", status: "PRESENT", time: undefined },
      { date: "14-Oct-2026", status: "PRESENT", time: undefined },
    ]);
    expect(a[1]).toMatchObject({ component: "Lab", conducted: null, attended: null, notMarked: true, rows: [] });
  });
  it("rejects inconsistent counts", () => {
    const bad = '<ul class="md-card-list"><li><span>2</span>Number of classes Conducted</li><li><span>5</span>Number of classes Attended</li></ul>';
    expect(() => attendance(bad)).toThrow(/more classes attended/);
  });
});

describe("gradebook", () => {
  it("reads categories with weights, marks, class averages and unmarked placeholders", () => {
    const g = gradebook(page("gradebook.html"));
    expect(g.map((c) => [c.component, c.name, c.weightPct, c.shownPct])).toEqual([
      ["Lecture", "Quizzes", 10, 7],
      ["Lecture", "Mid Semester Exam", 30, 21],
      ["Lab", "Lab Work", 25, 22.5],
    ]);
    expect(g[0].marks[0]).toEqual({ title: "Quiz 1", max: 10, obtained: 8, classAverage: 6.5, likelyUnmarked: false });
    expect(g[0].marks[2].likelyUnmarked).toBe(true);
    // No header row in the lab table: observed column order is used; "-" stays null.
    expect(g[2].marks[1]).toEqual({ title: "Lab 2", max: 10, obtained: null, classAverage: null, likelyUnmarked: false });
  });
});

describe("results", () => {
  it("reads terms, SGPA/CGPA and course grades", () => {
    const r = results(page("results.html"));
    expect(r.map((t) => [t.term, t.sgpa, t.cgpa, t.courses.length])).toEqual([
      ["Fall 2025", 3.57, 3.57, 2],
      ["Spring 2026", 4, 3.73, 1],
    ]);
    expect(r[0].courses[1]).toEqual({ course: "Calculus & Analytical Geometry", creditHours: 3, gradePoints: 9, grade: "B" });
  });
});

describe("timetable", () => {
  it("reads weekly classes with day, times, room and instructor", () => {
    const t = timetable(page("schedule.html"));
    expect(t).toHaveLength(3);
    expect(t[0]).toEqual({ dayOfWeek: 1, start: "09:00", end: "09:50", course: "Data Structures & Algorithms", section: "BSCS-2025-A", room: "CR-12", instructor: "Dr. Example One" });
    expect(t[2]).toMatchObject({ dayOfWeek: 3, course: "Linear Algebra", room: "CR-7" });
  });
});
