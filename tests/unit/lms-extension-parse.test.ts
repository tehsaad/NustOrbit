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
    expect(P.assignView(page("assign-view.html"))).toEqual({ status: "SUBMITTED", dueAt: "2026-11-10T18:59:00.000Z", opensAt: "2026-11-02T19:00:00.000Z", submittedAt: "2026-11-10T16:56:00.000Z", grade: null, maxMarks: null });
  });

  it("reads Opens and Due from the activity dates on an assignment page", () => {
    const doc = parse(`<div data-region="activity-dates"><div><strong>Opened:</strong> Thursday, 19 November 2026, 11:00 PM</div><div><strong>Due:</strong> Thursday, 19 November 2026, 11:59 PM</div></div>
      <table class="generaltable"><tr><th>Submission status</th><td>No submissions have been made yet</td></tr></table>`);
    const v = P.assignView(doc);
    expect(v.status).toBe("NOT_SUBMITTED");
    expect(v.opensAt).toBe("2026-11-19T18:00:00.000Z");
    expect(v.dueAt).toBe("2026-11-19T18:59:00.000Z");
    const later = parse(`<div data-region="activity-dates"><div>Opens: Monday, 4 January 2027, 9:00 AM</div><div>Due: Tuesday, 5 January 2027, 5:00 PM</div></div>`);
    expect(P.assignView(later).opensAt).toBe("2027-01-04T04:00:00.000Z");
  });

  it("reads activities, weeks and completion from the LMS's course state", () => {
    const state = JSON.stringify({
      course: { id: "5" },
      section: [{ id: "70", number: 3, title: "7 September - 13 September" }],
      cm: [
        { id: "101", name: "Lab 3 submission Section D", module: "assign", modname: "Assignment", sectionid: "70", sectionnumber: 3, uservisible: true, istrackeduser: true, completionstate: 1 },
        { id: "102", name: "Lab 3 submission Section E", module: "assign", modname: "Assignment", sectionid: "70", sectionnumber: 3, uservisible: true, istrackeduser: true, completionstate: 0 },
        { id: "103", name: "Lec-23", module: "resource", modname: "File", sectionid: "70", sectionnumber: 3, uservisible: true },
        { id: "104", name: "Hidden", module: "resource", sectionid: "70", uservisible: false },
      ],
    });
    const acts = P.stateActivities(state);
    expect(Object.keys(acts)).toEqual(["101", "102", "103"]);
    expect(acts["101"]).toMatchObject({ modname: "assign", section: "7 September - 13 September", sectionNum: 3, completion: "done" });
    expect(acts["102"].completion).toBe("todo");
    expect(acts["103"]).toMatchObject({ modname: "resource", completion: null });
    expect(P.stateActivities("not json")).toEqual({});
  });

  it("reads due items and pending submissions from the timeline", () => {
    const items = P.timelineItems([
      { name: "Lab 3 is due", activityname: "Lab 3", modulename: "assign", instance: 9, timesort: 1797000000, url: "https://lms.example.edu/mod/assign/view.php?id=101", course: { id: 5 }, action: { name: "Add submission", actionable: true }, overdue: false },
      { name: "Quiz", modulename: "quiz", instance: 4, timesort: 1797100000, url: "https://lms.example.edu/mod/quiz/view.php?id=200", course: { id: 5 }, action: { name: "Attempt quiz now", actionable: false } },
    ]);
    expect(items["101"]).toMatchObject({ cmid: "101", name: "Lab 3", courseId: "5", dueAt: new Date(1797000000 * 1000).toISOString(), pending: true });
    expect(items["200"].pending).toBe(false);
  });

  it("tells courses from other groups", () => {
    expect(P.looksLikeCourse("CS-110-F'26 DE 2K26-BSCS-16")).toBe(true);
    expect(P.looksLikeCourse("MATH-125-F'26 CDE")).toBe(true);
    expect(P.looksLikeCourse("Batch-Reps-2K26 batch")).toBe(false);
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
