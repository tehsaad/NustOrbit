import { describe, expect, it } from "vitest";
import { diffSnapshots, markDetail, summarize, type Snapshot } from "@/domain/activity";

const base: Snapshot = {
  marks: [
    { key: "QALAM:q1", source: "QALAM", courseId: "c1", course: "CS-212", title: "Quiz 1", obtained: 8, max: 10, weightPct: 3.333, classAverage: 6.5 },
    { key: "QALAM:q2", source: "QALAM", courseId: "c1", course: "CS-212", title: "Quiz 2", obtained: null, max: 10, weightPct: 3.333, classAverage: null },
  ],
  assignments: [{ key: "LMS:a1", source: "LMS", courseId: "c1", course: "CS-212", title: "Lab 4", dueAt: new Date("2026-12-10T18:59:00Z"), status: "NOT_SUBMITTED", obtained: null, max: 10 }],
  grades: [],
};

describe("markDetail", () => {
  it("shows marks, percentage, weightage, course points and class average", () => {
    expect(markDetail({ obtained: 7, max: 10, weightPct: 3.333, classAverage: 6.1 })).toBe("7/10 (70%) · weight 3.33% → 2.33 of 3.33 course points · class avg 6.1/10");
    expect(markDetail({ obtained: 35, max: 50, weightPct: null, classAverage: null })).toBe("35/50 (70%) · weight not published");
  });
});

describe("diffSnapshots", () => {
  it("reports nothing when nothing changed", () => {
    expect(diffSnapshots(base, base)).toEqual([]);
  });

  it("reports new marks, changed marks, submission updates, new assignments and grades", () => {
    const after: Snapshot = {
      marks: [
        { ...base.marks[0], obtained: 9 },
        { ...base.marks[1], obtained: 7, classAverage: 6.1 },
        { key: "QALAM:mid", source: "QALAM", courseId: "c1", course: "CS-212", title: "OHT 1", obtained: 35, max: 50, weightPct: 30, classAverage: 29.4 },
      ],
      assignments: [
        { ...base.assignments[0], status: "GRADED", obtained: 9 },
        { key: "LMS:a2", source: "LMS", courseId: "c1", course: "CS-212", title: "Lab 5", dueAt: new Date("2026-12-17T18:59:00Z"), status: "NOT_SUBMITTED", obtained: null, max: 10 },
      ],
      grades: [{ key: "QALAM:g1", source: "QALAM", courseId: "c0", course: "CS-110", term: "Fall 2025", letter: "A", points: 4 }],
    };
    const d = diffSnapshots(base, after, "Asia/Karachi");
    expect(d.map((e) => [e.kind, e.title])).toEqual([
      ["MARK_CHANGED", "CS-212 · Mark updated: Quiz 1"],
      ["NEW_MARK", "CS-212 · New mark: Quiz 2"],
      ["NEW_MARK", "CS-212 · New mark: OHT 1"],
      ["SUBMISSION_CHANGED", "CS-212 · Lab 4: Graded"],
      ["NEW_MARK", "CS-212 · Graded: Lab 4"],
      ["NEW_ASSIGNMENT", "CS-212 · New assignment: Lab 5"],
      ["GRADE_POSTED", "CS-212 · Official grade (Fall 2025): A".replace("CS-212", "CS-110")],
    ]);
    expect(d[0].detail).toBe("8/10 → 9/10 (90%) · weight 3.33% → 3 of 3.33 course points · class avg 6.5/10");
    expect(d[2].detail).toContain("weight 30% → 21 of 30 course points");
    expect(d[3].detail).toBe("Submission status Not submitted → Graded");
    expect(d[5].detail).toBe("Due Thu 17 Dec, 23:59");
    expect(new Set(d.map((e) => e.entityKey)).size).toBe(d.length);
  });

  it("ignores newly listed assessments that have no mark yet", () => {
    const after = { ...base, marks: [...base.marks, { key: "QALAM:q3", source: "QALAM" as const, courseId: "c1", course: "CS-212", title: "Quiz 3", obtained: null, max: 10, weightPct: null, classAverage: null }] };
    expect(diffSnapshots(base, after)).toEqual([]);
  });
});

describe("summarize", () => {
  it("notifies only for marks, grades and new assignments", () => {
    expect(summarize([])).toBeNull();
    expect(summarize([{ kind: "SUBMISSION_CHANGED", title: "c" }])).toBeNull();
    expect(summarize([{ kind: "NEW_MARK", title: "CS-212 · New mark: Quiz 2" }])).toEqual({ title: "New mark uploaded", body: "CS-212 · New mark: Quiz 2" });
    expect(summarize([{ kind: "NEW_ASSIGNMENT", title: "CS-250 · New assignment: A3" }, { kind: "SUBMISSION_CHANGED", title: "c" }])).toEqual({ title: "New assignment uploaded", body: "CS-250 · New assignment: A3" });
    expect(summarize([{ kind: "NEW_MARK", title: "a" }, { kind: "GRADE_POSTED", title: "b" }, { kind: "SUBMISSION_CHANGED", title: "c" }, { kind: "NEW_ASSIGNMENT", title: "d" }])).toEqual({
      title: "New marks and assignments",
      body: "2 marks and 1 new assignment. Open Orbit to see them.",
    });
  });
});
