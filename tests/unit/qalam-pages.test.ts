import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { attendance, timetable, roomAndKind } from "@/domain/qalam-parse";
import {
  assessmentSchedule,
  classChangeFromText,
  courseAnnouncements,
  courseOutline,
  datesheet,
  gradePolicy,
  invoiceState,
  invoices,
  money,
  notifications,
  parseQalamDateTime,
  timeRange,
} from "@/domain/qalam-pages";

const page = (name: string) => readFileSync(path.join(__dirname, "../fixtures/qalam", name), "utf8");

describe("course outline", () => {
  it("reads official weightages per component, books and learning outcomes", () => {
    const o = courseOutline(page("outline.html"));
    expect(o.map((x) => x.component)).toEqual(["Lecture", "Lab"]);
    expect(o[0].weightages.map((w) => [w.type, w.weightPct, w.considerTop])).toEqual([
      ["Quiz", 10, 3],
      ["Assignment", 10, null],
      ["Mid Term", 30, null],
      ["Final Term", 50, null],
    ]);
    expect(o[1].weightages.map((w) => [w.component, w.type, w.weightPct])).toEqual([
      ["Lab", "Lab Work", 70],
      ["Lab", "Lab Final", 30],
    ]);
    expect(o[0].books).toEqual([{ kind: "TEXT", title: "Example Algorithms Textbook", authors: "A. Author, B. Author", edition: "4th", publisher: "Example Press", year: "2022" }]);
    expect(o[0].clos).toEqual([{ code: "CLO-1", plo: "PLO-2", description: "Analyse the running time of algorithms", domain: "C-4" }]);
    // "No Activities" / "No Web Resources" placeholders are not rows.
    expect(o[0].weeks).toEqual([]);
    expect(o[0].webResources).toEqual([]);
  });

  it("refuses a page without any outline", () => {
    expect(() => courseOutline("<html><body><p>Hello</p></body></html>")).toThrow(/No course outline/);
  });
});

describe("grade points page", () => {
  it("reads weightage, allowed range and the counting rule", () => {
    const p = gradePolicy(page("gradepoints.html"));
    expect(p[0]).toEqual({ component: "Lecture", type: "Quiz", weightPct: 10, considerTop: null, rangeMin: 10, rangeMax: 15, consideration: "Average of All" });
    expect(p.filter((x) => x.component === "Lab").map((x) => x.type)).toEqual(["Lab Work", "Lab Final"]);
  });
});

describe("assessment schedule", () => {
  it("lists assessments with Qalam's dates per component", () => {
    const a = assessmentSchedule(page("assessment.html"));
    expect(a.map((x) => [x.component, x.name, x.type, x.date])).toEqual([
      ["Lecture", "Assignment 1", "Assignment", "2026-10-01 00:00"],
      ["Lecture", "Quiz 1", "Quiz", "2026-10-14 09:00"],
      ["Lecture", "Quiz 2", "Quiz", "2026-10-28 00:00"],
      ["Lecture", "Mid Term", "Mid Term", "2026-11-02 10:00"],
      ["Lab", "Lab Task 1", "Lab Work", "2026-10-05 14:00"],
    ]);
  });

  it("treats Qalam's 00:00 as a date without a time", () => {
    expect(parseQalamDateTime("2026-10-28 00:00")).toEqual({ date: { y: 2026, m: 10, d: 28 }, minutes: null });
    expect(parseQalamDateTime("2026-10-14 09:00")).toEqual({ date: { y: 2026, m: 10, d: 14 }, minutes: 540 });
    expect(parseQalamDateTime("2026-12-07 17:21:48")!.minutes).toBe(17 * 60 + 21);
    expect(parseQalamDateTime("21-Sep-2026 2:30 PM")).toEqual({ date: { y: 2026, m: 9, d: 21 }, minutes: 14 * 60 + 30 });
    expect(parseQalamDateTime("soon")).toBeNull();
  });
});

describe("announcements and notifications", () => {
  it("reads course announcements and skips the empty placeholder", () => {
    const a = courseAnnouncements(page("course_info.html"));
    expect(a.map((x) => x.subject)).toEqual(["Make-up class", "Class cancelled", "Quiz 2 syllabus"]);
    expect(a[0].attachmentUrl).toBe("https://qalam.nust.edu.pk/student/course/info/9101/attachment/1");
    expect(courseAnnouncements(page("course_info_empty.html"))).toEqual([]);
  });

  it("reads portal notifications with their timestamp", () => {
    const n = notifications(page("notifications.html"));
    expect(n).toEqual([
      { postedAt: "2026-12-07 17:21:48", title: "A new advisory session First Session has been scheduled", body: "Please attend the advisory session with your advisor." },
      { postedAt: "2026-10-21 08:05:00", title: "Linear Algebra make-up class", body: "MATH-121 make-up class on 24-Oct-2026 at 2:00 PM to 2:50 PM." },
    ]);
  });
});

describe("make-up / cancelled classes from notice text", () => {
  it("needs an explicit kind and date", () => {
    expect(classChangeFromText("Make-up class", "A make-up lecture will be held on 23-Oct-2026 from 10:00 AM to 10:50 AM in CR-12.")).toEqual({
      kind: "MAKEUP",
      date: { y: 2026, m: 10, d: 23 },
      start: "10:00",
      end: "10:50",
      room: "CR-12",
    });
    expect(classChangeFromText("Class cancelled", "The class on 19-Oct-2026 at 9:00 AM is cancelled.")).toMatchObject({ kind: "CANCELLED", date: { y: 2026, m: 10, d: 19 }, start: "09:00" });
    expect(classChangeFromText("Class rescheduled", "Thursday's lecture of 2026-10-22 is rescheduled to 2026-10-24 at 11:00")).toMatchObject({ kind: "RESCHEDULED", date: { y: 2026, m: 10, d: 24 }, start: "11:00" });
    expect(classChangeFromText("Extra class on 5th November 2026 at 3 pm")).toMatchObject({ kind: "MAKEUP", date: { y: 2026, m: 11, d: 5 }, start: "15:00" });
  });

  it("ignores notices that don't announce a class change, or give no date", () => {
    expect(classChangeFromText("Quiz 2 syllabus", "Quiz 2 covers lectures 5 to 8.")).toBeNull();
    expect(classChangeFromText("A new advisory session First Session has been scheduled")).toBeNull();
    expect(classChangeFromText("Make-up class", "A make-up class will be announced soon.")).toBeNull();
    expect(classChangeFromText("Fee deadline cancelled", "on 2026-10-10")).toBeNull();
  });
});

describe("datesheet", () => {
  it("returns nothing when Qalam says no datesheet is notified", () => {
    expect(datesheet(page("datesheet_empty.html"))).toEqual([]);
  });

  it("reads exams by column names", () => {
    expect(datesheet(page("datesheet.html"))).toEqual([
      { course: "Data Structures & Algorithms", code: "CS-212", date: "2026-12-22", start: "09:00", end: "12:00", venue: "Hall A", kind: "Final Term", seat: null },
      { course: "Linear Algebra", code: "MATH-121", date: "24-Dec-2026", start: "14:00", end: "17:00", venue: null, kind: "Final Term", seat: null },
    ]);
    expect(timeRange("9:00 AM to 12:00 PM")).toEqual(["09:00", "12:00"]);
  });

  it("refuses an unrecognisable page", () => {
    expect(() => datesheet("<html><body><div id='page_content_inner'><p>Maintenance</p></div></body></html>")).toThrow(/datesheet could not be read/);
  });
});

describe("invoices", () => {
  it("reads challans with amount, status and dates", () => {
    const i = invoices(page("invoices.html"));
    expect(i).toEqual([
      { challanId: "100200300", invoiceDate: "2026-07-20", dueDate: "2026-08-05", term: "Fall 2026", semester: "Semester 3", type: "Semester Fee", scholarshipPct: 0, amount: 185600, status: "Paid", paidDate: "2026-08-01" },
      { challanId: "100200301", invoiceDate: "2026-12-01", dueDate: "2026-12-20", term: "Spring 2027", semester: "Semester 4", type: "Semester Fee", scholarshipPct: 25, amount: 139200, status: "Unpaid", paidDate: null },
    ]);
    expect(i.map(invoiceState)).toEqual(["PAID", "UNPAID"]);
  });

  it("reads an empty list (the header-only table Qalam shows)", () => {
    const empty = page("invoices.html").replace(/<tbody>[\s\S]*<\/tbody>/, "");
    expect(invoices(empty)).toEqual([]);
  });

  it("parses money and states", () => {
    expect(money("Rs. 125,400")).toBe(125400);
    expect(money("-")).toBeNull();
    expect(invoiceState({ status: "Cancelled", paidDate: null })).toBe("CANCELLED");
    expect(invoiceState({ status: "Not Paid", paidDate: null })).toBe("UNPAID");
    expect(invoiceState({ status: null, paidDate: "2026-01-01" })).toBe("PAID");
  });
});

describe("real-portal details", () => {
  it("splits the room from the class kind and reads the course code from the section", () => {
    expect(roomAndKind("DM-04\n   (\n   Lecture\n   )")).toEqual({ room: "DM-04", kind: "LECTURE" });
    expect(roomAndKind("Computing Lab-02 ( Lab )")).toEqual({ room: "Computing Lab-02", kind: "LAB" });
    expect(roomAndKind("CR-7")).toEqual({ room: "CR-7" });
    const html = `<div class="cd-schedule"><ul><li class="cd-schedule__group"><div class="cd-schedule__top-info"><span>Tuesday</span></div><ul>
      <li class="cd-schedule__event"><a data-start="09:00" data-end="12:00" data-event="event-1" href="#"><em class="cd-schedule__name">Lab Engineer</em><span class="cd-schedule__name">Programming Fundamentals</span><span class="cd-schedule__name">CS-110-Fall-26-SEECS/BSCS/2026F-D</span><span class="cd-schedule__name">Computing Lab-04 ( Lab )</span><span class="cd-schedule__name"></span></a></li>
    </ul></li></ul></div>`;
    expect(timetable(html)).toEqual([{ dayOfWeek: 2, start: "09:00", end: "12:00", course: "Programming Fundamentals", section: "CS-110-Fall-26-SEECS/BSCS/2026F-D", room: "Computing Lab-04", instructor: "Lab Engineer", kind: "LAB", code: "CS-110" }]);
  });

  it("reads Qalam's attendance Fine column", () => {
    const html = `<ul class="uk-tab" data-uk-tab="{connect:'#tabs_anim1'}"><li><a>Course ( CS-110-Fall-26-SEECS/BSCS/2026F-D-Lecture )</a></li></ul><ul id="tabs_anim1"><li>
      <ul class="md-card-list"><li><span>2</span>Number of classes Conducted</li><li><span>1</span>Number of classes Attended</li></ul>
      <table><thead><tr><th>Sr. no</th><th>Date</th><th>Status</th><th>Fine</th></tr></thead><tbody>
      <tr><td>1</td><td>2026-09-08</td><td>Present</td><td></td></tr><tr><td>2</td><td>2026-09-15</td><td>Absent</td><td>500</td></tr></tbody></table></li></ul>`;
    const [a] = attendance(html);
    expect(a.rows).toEqual([
      { date: "2026-09-08", status: "PRESENT" },
      { date: "2026-09-15", status: "ABSENT", fine: 500 },
    ]);
  });
});
