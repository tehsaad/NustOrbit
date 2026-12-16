import { describe, expect, it, vi } from "vitest";

const sent: { userId: string; title: string; body: string; url?: string; phones?: boolean }[] = [];
vi.mock("@/server/notify/channels", () => ({
  sendPush: async (userId: string, p: { title: string; body: string; url?: string }, opts: { phones?: boolean } = {}) => {
    sent.push({ userId, title: p.title, body: p.body, url: p.url, phones: opts.phones });
    return { delivered: 1 };
  },
}));

const { db } = await import("@/server/db");
const { dispatchAlerts } = await import("@/server/notify/alerts");
const { nativeSchedule } = await import("@/server/queries/native-schedule");
const { makeUser } = await import("./helpers");

// Sunday 13 Dec 2026, 19:30 in Karachi: half an hour after the weekly digest time.
const now = new Date("2026-12-13T14:30:00Z");
const h = (hours: number) => new Date(now.getTime() + hours * 3600_000);

describe("quiz, exam and digest alerts", () => {
  it("sends each real alert once, to browsers only", async () => {
    const userId = await makeUser("alerts-web");
    const quiet = await makeUser("alerts-no-consent", { consent: false });
    const course = await db.course.create({ data: { userId, name: "Data Structures", code: "CS-212" } });
    await db.calendarEvent.create({ data: { userId, courseId: course.id, title: "Quiz 2", kind: "QUIZ", startsAt: h(47), endsAt: h(48), createdAt: h(-200), source: "LMS" } });
    await db.calendarEvent.create({ data: { userId, courseId: course.id, title: "Far quiz", kind: "QUIZ", startsAt: h(60), endsAt: h(61), createdAt: h(-200), source: "LMS" } });
    await db.calendarEvent.create({ data: { userId, title: "Party", kind: "PERSONAL", startsAt: h(10), endsAt: h(11), createdAt: h(-200) } });
    await db.calendarEvent.create({ data: { userId: quiet, title: "Hidden quiz", kind: "QUIZ", startsAt: h(40), endsAt: h(41), createdAt: h(-200) } });

    const first = await dispatchAlerts(now);
    const mine = sent.filter((s) => s.userId === userId || s.userId === quiet);
    expect(mine.map((s) => s.title).sort()).toEqual(["Quiz in 2 days: Quiz 2", "Your week ahead"]);
    expect(mine.every((s) => s.phones === false)).toBe(true);
    expect(mine.find((s) => s.title === "Your week ahead")!.body).toBe("This week: 2 quiz/exams (Quiz 2 Tue, Far quiz Wed).");
    expect(first.exams).toBeGreaterThanOrEqual(1);

    // Overlapping cron runs don't send anything twice.
    const before = sent.length;
    await dispatchAlerts(new Date(now.getTime() + 60_000));
    expect(sent.slice(before).filter((s) => s.userId === userId)).toHaveLength(0);
  });

  it("puts the same alerts on the Android schedule", async () => {
    const userId = await makeUser("alerts-phone");
    await db.calendarEvent.create({ data: { userId, title: "Midterm", kind: "EXAM", startsAt: h(24 * 5), endsAt: h(24 * 5 + 2), createdAt: h(-200) } });
    const items = await nativeSchedule(userId, now);
    const exam = items.find((i) => i.kind === "exam")!;
    expect(exam).toMatchObject({ title: "Exam in 2 days: Midterm", at: h(24 * 3).toISOString(), url: "/calendar" });
    expect(items.filter((i) => i.kind === "digest").map((i) => i.at)).toEqual(["2026-12-20T14:00:00.000Z", "2026-12-27T14:00:00.000Z"]);
  });
});
