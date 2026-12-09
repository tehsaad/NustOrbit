import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { nativeSchedule } from "@/server/queries/native-schedule";
import { makeUser } from "./helpers";

describe("Android app notification schedule", () => {
  it("lists 2-day due alerts and the student's reminders, never classes or exams", async () => {
    const userId = await makeUser("native");
    await db.userPreference.update({ where: { userId }, data: { timezone: "Asia/Karachi", defaultReminderMinutes: 60 } });
    const now = new Date("2026-12-07T03:00:00Z"); // Monday 08:00 in Karachi
    const h = (hours: number) => new Date(now.getTime() + hours * 3600_000);
    const course = await db.course.create({ data: { userId, name: "Data Structures", code: "CS-212" } });
    const posted = h(-24 * 7);
    await db.assignment.create({ data: { userId, courseId: course.id, title: "Lab 4", dueAt: h(53), createdAt: posted } });
    await db.assignment.create({ data: { userId, courseId: course.id, title: "Posted late", dueAt: h(60), createdAt: h(20) } });
    await db.assignment.create({ data: { userId, title: "Due tomorrow", dueAt: h(20), createdAt: posted } });
    await db.assignment.create({ data: { userId, title: "Submitted already", dueAt: h(70), universityStatus: "SUBMITTED", createdAt: posted } });
    await db.calendarEvent.create({ data: { userId, title: "Midterm", kind: "EXAM", startsAt: h(48), endsAt: h(50) } });
    await db.reminder.create({ data: { userId, title: "Pay fee", remindAt: h(2), recurrence: "DAILY", timezone: "Asia/Karachi" } });
    await db.timetableEntry.create({ data: { userId, courseId: course.id, title: "Data Structures", dayOfWeek: 1, startTime: "10:00", endTime: "10:50", timezone: "Asia/Karachi", room: "CR-12" } });
    await db.reminder.create({ data: { userId, title: "Far away", remindAt: h(24 * 30) } });

    const items = await nativeSchedule(userId, now, 3);
    expect(items.slice(0, 2).map((i) => [i.kind, i.title, i.at])).toEqual([
      ["reminder", "Pay fee", "2026-12-07T05:00:00.000Z"],
      ["deadline", "Due in 2 days: Lab 4", "2026-12-07T08:00:00.000Z"],
    ]);
    expect(items.find((i) => i.kind === "deadline")?.body).toBe("CS-212: due Wed 9 Dec, 13:00. Not submitted yet.");
    expect(items.filter((i) => i.kind === "deadline")).toHaveLength(1); // not "Posted late", "Due tomorrow" or "Submitted already"
    expect(items.filter((i) => i.kind === "reminder")).toHaveLength(3); // daily, within 3 days
    expect(items.some((i) => /Midterm|Data Structures at|Far away/.test(i.title))).toBe(false);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    expect(items.every((i, k) => k === 0 || items[k - 1].at <= i.at)).toBe(true);
  });

  it("shows new marks and new assignments right away, but not submission updates", async () => {
    const userId = await makeUser("native-updates");
    await db.userPreference.update({ where: { userId }, data: { timezone: "Asia/Karachi" } });
    const base = { userId, source: "QALAM" as const, entityKey: "k", detail: null };
    await db.activityEvent.create({ data: { ...base, kind: "NEW_MARK", entityKey: "m", title: "CS-212 · New mark: Quiz 3" } });
    await db.activityEvent.create({ data: { ...base, kind: "SUBMISSION_CHANGED", entityKey: "s", title: "CS-212 · Lab 8 report" } });
    await db.activityEvent.create({ data: { ...base, kind: "NEW_ASSIGNMENT", entityKey: "a", title: "CS-250 · New assignment: A3" } });
    const items = await nativeSchedule(userId);
    expect(items.filter((i) => i.kind === "update").map((i) => i.title)).toEqual(["CS-212 · New mark: Quiz 3", "CS-250 · New assignment: A3"]);
  });
});
