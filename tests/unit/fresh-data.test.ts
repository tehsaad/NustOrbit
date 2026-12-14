import { describe, expect, it } from "vitest";
import { courseCodeKey } from "@/domain/names";
import { categoryBreakdown, currentCoursePct } from "@/domain/grades";
import { buildBell, unreadCount } from "@/domain/notifications";

describe("course codes for merging LMS courses into Qalam ones", () => {
  it("finds the bare code in LMS and Qalam spellings", () => {
    expect(courseCodeKey("CS-110-F'26 DE 2K26-BSCS-16")).toBe("CS110");
    expect(courseCodeKey(null, "CS-110 Fundamentals of Computer Programming")).toBe("CS110");
    expect(courseCodeKey("MATH-125-Discrete Structures CDE 2K26-BSCS-16")).toBe("MATH125");
    expect(courseCodeKey("HU 131")).toBe("HU131");
  });
  it("is null for LMS pages that aren't courses", () => {
    expect(courseCodeKey("E Voting for Batch Reps for 2026")).toBeNull();
    expect(courseCodeKey(null, "Student Affairs 2K26-BSCS-16")).toBeNull();
  });
});

describe("course percentage so far", () => {
  const items = [
    { title: "A1", obtainedMarks: 9, maxMarks: 10, weightPct: null, categoryName: "Assignments", categoryWeightPct: 5, categoryShownPct: 92 },
    { title: "Q1", obtainedMarks: 6, maxMarks: 10, weightPct: null, categoryName: "Quiz", categoryWeightPct: 15, categoryShownPct: 60 },
    { title: "Mid", obtainedMarks: 34, maxMarks: 60, weightPct: null, categoryName: "Mid Term", categoryWeightPct: 30, categoryShownPct: 57 },
    { title: "Final", obtainedMarks: null, maxMarks: 100, weightPct: null, categoryName: "Final Term", categoryWeightPct: 50, categoryShownPct: 0 },
  ];
  it("ignores a Qalam total larger than the graded weight and never passes 100%", () => {
    const cats = categoryBreakdown(items)!;
    expect(cats.qalamPoints).toBeNull();
    // (90×5 + 60×15 + 56.67×30) / 50
    expect(cats.estimatedPct).toBeCloseTo(61, 0);
    const pct = currentCoursePct({ weightedPctSoFar: null }, cats);
    expect(pct).toBe(cats.estimatedPct);
    expect(pct!).toBeLessThanOrEqual(100);
  });
  it("prefers weighted items, then Qalam's own points", () => {
    expect(currentCoursePct({ weightedPctSoFar: 72 }, categoryBreakdown(items))).toBe(72);
    const shown = categoryBreakdown([{ title: "Q", obtainedMarks: 8, maxMarks: 10, weightPct: null, categoryName: "Quiz", categoryWeightPct: 10, categoryShownPct: 8 }]);
    expect(currentCoursePct({ weightedPctSoFar: null }, shown)).toBe(80);
  });
});

describe("notification bell", () => {
  const now = new Date("2026-12-14T18:00:00Z");
  const course = { code: "CS-110", name: "Fundamentals" };
  const input = {
    events: [
      { id: "e1", kind: "NEW_MARK", title: "CS-123 · New mark: Quiz 4", detail: "8/10", url: "/marks", createdAt: new Date("2026-12-14T10:00:00Z"), seenAt: null },
      { id: "e2", kind: "NEW_NOTICE", title: "Qalam notification", detail: null, url: null, createdAt: new Date("2026-12-13T10:00:00Z"), seenAt: new Date() },
      { id: "e3", kind: "SOMETHING_NEW", title: "Lec-23 (PDF) added", detail: null, url: "/courses", createdAt: new Date("2026-12-14T09:00:00Z"), seenAt: null },
    ],
    deadlines: [
      { id: "a1", title: "Assignment #2", dueAt: new Date("2026-12-14T18:59:00Z"), course },
      { id: "a2", title: "Far away", dueAt: new Date("2026-12-19T18:59:00Z"), course },
    ],
    exams: [
      { id: "x1", title: "Quiz 3", kind: "QUIZ", startsAt: new Date("2026-12-16T04:00:00Z"), course },
      { id: "x2", title: "Lecture", kind: "CLASS", startsAt: new Date("2026-12-15T04:00:00Z"), course },
    ],
  };
  it("lists near deadlines and exams first, then updates, with an unread count", () => {
    const items = buildBell(input, now);
    expect(items.map((i) => i.title)).toEqual(["Due in 59m: Assignment #2", "Quiz in 34h: Quiz 3", "CS-123 · New mark: Quiz 4", "Qalam notification", "Lec-23 (PDF) added"]);
    expect(items[4]).toMatchObject({ kind: "update", url: "/courses" });
    expect(unreadCount(items)).toBe(4);
  });
  it("keeps alerts read on this device, until their date moves", () => {
    const first = buildBell(input, now);
    const seen = new Set(first.filter((i) => i.upcoming).map((i) => i.key));
    expect(unreadCount(buildBell(input, now, seen))).toBe(2);
    const moved = { ...input, deadlines: [{ ...input.deadlines[0], dueAt: new Date("2026-12-14T19:30:00Z") }] };
    expect(unreadCount(buildBell(moved, now, seen))).toBe(3);
  });
});
