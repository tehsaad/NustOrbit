import { describe, expect, it } from "vitest";
import { daysUntil, digestText, examAlertFor, lastDigestTime, milestoneDates, nextDigestTimes, reflectionFor, streak } from "@/domain/alerts";
import { categoryBreakdown } from "@/domain/grades";

const TZ = "Asia/Karachi";
const d = (s: string) => new Date(s);

describe("quiz and exam alerts", () => {
  const quiz = { title: "Quiz 3", kind: "QUIZ", startsAt: d("2026-12-16T05:00:00Z"), createdAt: d("2026-12-01T00:00:00Z"), course: { code: "CS-212", name: "DS" } };
  it("fires two days before a quiz on the calendar", () => {
    const a = examAlertFor(quiz, TZ)!;
    expect(a.at).toEqual(d("2026-12-14T05:00:00Z"));
    expect(a.title).toBe("Quiz in 2 days: Quiz 3");
    expect(a.body).toMatch(/^CS-212: /);
  });
  it("announces a quiz added late right away instead of skipping it", () => {
    const late = examAlertFor({ ...quiz, createdAt: d("2026-12-15T06:00:00Z") }, TZ)!;
    expect(late.at).toEqual(d("2026-12-15T06:00:00Z"));
    expect(late.title).toMatch(/^Quiz tomorrow/);
  });
  it("ignores anything that isn't a quiz or exam", () => {
    expect(examAlertFor({ ...quiz, kind: "DEADLINE" }, TZ)).toBeNull();
  });
  it("counts whole days in the student's timezone", () => {
    expect(daysUntil(d("2026-12-16T05:00:00Z"), d("2026-12-12T18:59:00Z"), TZ)).toBe(4); // 23:59 PKT on the 12th
    expect(daysUntil(d("2026-12-12T20:00:00Z"), d("2026-12-12T10:00:00Z"), TZ)).toBe(1);
  });
});

describe("weekly digest", () => {
  it("is due Sunday 19:00 local", () => {
    const [next] = nextDigestTimes(d("2026-12-12T10:00:00Z"), TZ); // Saturday
    expect(next).toEqual(d("2026-12-13T14:00:00Z"));
    expect(lastDigestTime(d("2026-12-13T15:00:00Z"), TZ)).toEqual(d("2026-12-13T14:00:00Z"));
    expect(lastDigestTime(d("2026-12-13T13:00:00Z"), TZ)).toEqual(d("2026-12-06T14:00:00Z"));
  });
  it("summarises only what's actually pending", () => {
    expect(digestText({ assignments: [], exams: [], tasks: [], overdue: 0 }, TZ).body).toMatch(/Nothing pending/);
    expect(digestText({ assignments: [{ title: "A1", dueAt: null }], exams: [{ title: "Quiz 1", kind: "QUIZ", startsAt: d("2026-12-15T05:00:00Z") }], tasks: [], overdue: 2 }, TZ).body).toBe("This week: 1 quiz/exam (Quiz 1 Tue), 1 assignment due, 2 overdue.");
  });
});

describe("post-class prompt", () => {
  it("opens a note for the course five minutes after class", () => {
    const r = reflectionFor({ title: "DS", endsAt: d("2026-12-14T06:00:00Z"), course: { id: "c1", code: "CS-212", name: "DS" } });
    expect(r.at).toEqual(d("2026-12-14T06:05:00Z"));
    expect(r.url).toBe("/notes/new?course=c1");
    expect(r.title).toBe("What did you learn in CS-212 today?");
  });
});

describe("streaks", () => {
  const now = d("2026-12-12T12:00:00Z");
  it("counts consecutive days ending today", () => {
    expect(streak([d("2026-12-12T08:00:00Z"), d("2026-12-11T08:00:00Z"), d("2026-12-10T08:00:00Z"), d("2026-12-08T08:00:00Z")], now, TZ)).toEqual({ current: 3, best: 3, today: true });
  });
  it("stays alive until the day ends", () => {
    expect(streak([d("2026-12-11T08:00:00Z"), d("2026-12-10T08:00:00Z")], now, TZ)).toEqual({ current: 2, best: 2, today: false });
  });
  it("breaks after a missed day but remembers the best", () => {
    expect(streak([d("2026-12-09T08:00:00Z"), d("2026-12-08T08:00:00Z"), d("2026-12-07T08:00:00Z")], now, TZ)).toEqual({ current: 0, best: 3, today: false });
  });
});

describe("milestones", () => {
  it("spreads steps before the deadline, the last 6 hours early", () => {
    const now = d("2026-12-12T07:00:00Z");
    const due = d("2026-12-18T18:59:00Z");
    const m = milestoneDates(now, due, 3, TZ);
    expect(m).toHaveLength(3);
    expect(m[2]).toEqual(d("2026-12-18T12:59:00Z"));
    expect(m[0] > now && m[0] < m[1] && m[1] < m[2]).toBe(true);
  });
  it("refuses when there isn't enough time", () => {
    expect(milestoneDates(d("2026-12-12T07:00:00Z"), d("2026-12-12T14:00:00Z"), 3, TZ)).toEqual([]);
  });
});

describe("Qalam categories", () => {
  it("uses Qalam's weights and totals as shown, with class averages per category", () => {
    const b = categoryBreakdown([
      { title: "Quiz 1", obtainedMarks: 8, maxMarks: 10, weightPct: null, classAverage: 6, categoryName: "Quizzes", categoryWeightPct: 10, categoryShownPct: 4 },
      { title: "Quiz 2", obtainedMarks: 0, maxMarks: 10, weightPct: null, classAverage: 7, categoryName: "Quizzes", categoryWeightPct: 10, categoryShownPct: 4 },
      { title: "Quiz 3", obtainedMarks: null, maxMarks: 10, weightPct: null, categoryName: "Quizzes", categoryWeightPct: 10, categoryShownPct: 4 },
      { title: "Mid", obtainedMarks: null, maxMarks: 50, weightPct: null, categoryName: "Midterm", categoryWeightPct: 30, categoryShownPct: 0 },
    ])!;
    expect(b.rows).toEqual([
      { name: "Quizzes", weightPct: 10, shownPct: 4, graded: 2, total: 3, youPct: 40, classPct: 65, gradedWeight: 6.67 },
      { name: "Midterm", weightPct: 30, shownPct: 0, graded: 0, total: 1, youPct: null, classPct: null, gradedWeight: 0 },
    ]);
    // 2 of 3 quizzes graded: 6.67 of the course; you 40% of it, the class 65%.
    expect(b).toMatchObject({ qalamPoints: 4, gradedWeight: 10, totalWeight: 40, gradedShare: 6.67, earnedPoints: 2.67, classPoints: 4.33, remainingWeight: 33.33, estimatedPct: 40, classEstimatedPct: 65 });
  });
  it("is null when nothing came from a Qalam category", () => {
    expect(categoryBreakdown([{ obtainedMarks: 1, maxMarks: 2, weightPct: 5 }])).toBeNull();
  });
});
