import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parse } from "node-html-parser";

// The extension's page readers are plain browser JS; run them over node-html-parser documents.
const P = createRequire(import.meta.url)(path.resolve(import.meta.dirname, "../../extension/lms-parse.js"));
const page = (name: string) => parse(readFileSync(path.resolve(import.meta.dirname, "../fixtures/lms-web", name), "utf8"));

describe("extension LMS page readers", () => {
  it("parses Moodle dates in Pakistan time", () => {
    expect(P.parseMoodleDate("Tuesday, 10 November 2026, 11:59 PM")).toBe("2026-11-10T18:59:00.000Z");
    expect(P.parseMoodleDate("Due: Friday, 18 December 2026, 12:00 PM")).toBe("2026-12-18T07:00:00.000Z");
    expect(P.parseMoodleDate("1 March 2026, 12:05 AM")).toBe("2026-02-28T19:05:00.000Z");
    expect(P.parseMoodleDate("-")).toBeNull();
  });

  it("reads the session key and the student's courses", () => {
    expect(P.sesskey(page("overview.html"))).toBe("AbC123xyz");
    expect(P.sesskey(page("profile.html"))).toBeNull();
    expect(P.overviewCourses(page("overview.html"))).toEqual([
      { id: "812", name: "Data Structures & Algorithms" },
      { id: "790", name: "Calculus II" },
    ]);
    expect(P.profileCourses(page("profile.html")).map((c: { id: string }) => c.id)).toEqual(["812", "830"]);
  });

  it("knows a signed-in page when NUST's sign-in (AMS) leaves the session key out of the logout link", () => {
    const dash = page("dashboard-sso.html");
    expect(P.pageConfig(dash)).toEqual({ wwwroot: "https://lms.example.edu", sesskey: "Zx9yW8v7" });
    expect(P.sesskey(dash)).toBe("Zx9yW8v7");
    expect(P.signedIn(dash)).toBe(true);
    expect(P.signedIn(page("login.html"))).toBe(false);
    expect(P.signedIn(page("overview.html"))).toBe(true);
  });

  it("finds courses from any course links as a fallback", () => {
    expect(P.courseLinks(page("dashboard-sso.html"))).toEqual([
      { id: "812", name: "CS-212" },
      { id: "790", name: "MATH-101" },
    ]);
  });

  it("reads which activities a course page restricts to another section's group", () => {
    expect(P.courseActivities(page("course.html"))).toEqual({
      "5501": { name: "Lab 3 Submission link for section C", modname: "assign", section: "12 January - 18 January", sectionNum: 6, fileType: null, restriction: "Restricted Not available unless: You belong to BSCS-14C", unavailable: true },
      "5502": { name: "Lab 3 Submission link for Section D", modname: "assign", section: "12 January - 18 January", sectionNum: 6, fileType: null, restriction: null, unavailable: false },
      "5503": { name: "Quiz 1", modname: "quiz", section: "12 January - 18 January", sectionNum: 6, fileType: null, restriction: null, unavailable: false },
      "5504": { name: "Lec-23", modname: "resource", section: "12 January - 18 January", sectionNum: 6, fileType: "pdf", restriction: null, unavailable: false },
    });
  });

  it("reads a course's assignment list with submission status and grades", () => {
    const doc = page("assign-index.html");
    expect(P.courseShortname(doc, "812")).toBe("CS-212");
    expect(P.assignIndex(doc, "812")).toEqual([
      { cmid: "4401", courseId: "812", title: "Lab 4", dueAt: "2026-11-10T18:59:00.000Z", status: "SUBMITTED", grade: null, maxMarks: null },
      { cmid: "4402", courseId: "812", title: "Assignment 2", dueAt: "2026-11-02T04:00:00.000Z", status: "GRADED", grade: 8.5, maxMarks: 10 },
      { cmid: "4410", courseId: "812", title: "Project proposal", dueAt: "2026-12-18T07:00:00.000Z", status: "NOT_SUBMITTED", grade: null, maxMarks: null },
    ]);
  });

  it("reads the submission status table on an assignment page", () => {
    expect(P.assignView(page("assign-view.html"))).toEqual({ status: "SUBMITTED", dueAt: "2026-11-10T18:59:00.000Z", submittedAt: "2026-11-10T16:56:00.000Z", grade: null, maxMarks: null });
  });

  it("reads grade items from the user report, skipping totals", () => {
    expect(P.userGrades(page("user-report.html"), "812")).toEqual([
      { itemId: "9001", courseId: "812", title: "Assignment 2", obtained: 8.5, max: 10, weightPct: 10 },
      { itemId: "9002", courseId: "812", title: "Quiz 1", obtained: null, max: 20, weightPct: 5 },
    ]);
  });

  it("builds the calendar export request for all events, recent and upcoming", () => {
    const f = P.calendarExportForm(page("export.html"));
    expect(f.action).toBe("https://lms.example.edu/calendar/export.php");
    expect(f.fields).toEqual([
      ["sesskey", "AbC123xyz"],
      ["_qf__core_calendar_export_form", "1"],
      ["events[exportevents]", "all"],
      ["period[timeperiod]", "recentupcoming"],
      ["export", "Export"],
    ]);
  });
});
