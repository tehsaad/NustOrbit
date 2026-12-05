import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { nativeSchedule } from "@/server/queries/native-schedule";
import { makeUser } from "./helpers";

describe("Android app notification schedule", () => {
  it("lists reminders, deadlines, exams and classes inside the horizon, soonest first", async () => {
    const userId = await makeUser("native");
    await db.userPreference.create({ data: { userId, timezone: "Asia/Karachi", defaultReminderMinutes: 60 } });
    const now = new Date("2026-12-07T03:00:00Z"); // Monday 08:00 in Karachi
    const h = (hours: number) => new Date(now.getTime() + hours * 3600_000);
    const course = await db.course.create({ data: { userId, name: "Data Structures", code: "CS-212" } });
    await db.assignment.create({ data: { userId, courseId: course.id, title: "Lab 4", dueAt: h(5) } });
    await db.assignment.create({ data: { userId, title: "Submitted already", dueAt: h(6), universityStatus: "SUBMITTED" } });
    await db.calendarEvent.create({ data: { userId, title: "Midterm", kind: "EXAM", startsAt: h(48), endsAt: h(50) } });
    await db.reminder.create({ data: { userId, title: "Pay fee", remindAt: h(2), recurrence: "DAILY", timezone: "Asia/Karachi" } });
    await db.timetableEntry.create({ data: { userId, courseId: course.id, title: "Data Structures", dayOfWeek: 1, startTime: "10:00", endTime: "10:50", timezone: "Asia/Karachi", room: "CR-12" } });
    await db.reminder.create({ data: { userId, title: "Far away", remindAt: h(24 * 30) } });

    const items = await nativeSchedule(userId, now, 3);
    const first = items.slice(0, 3).map((i) => [i.kind, i.title, i.at]);
    expect(first).toEqual([
      ["class", "CS-212 at 10:00", "2026-12-07T04:50:00.000Z"],
      ["reminder", "Pay fee", "2026-12-07T05:00:00.000Z"],
      ["deadline", "Due 13:00: Lab 4", "2026-12-07T07:00:00.000Z"],
    ]);
    expect(items.filter((i) => i.kind === "reminder")).toHaveLength(3); // daily, within 3 days
    expect(items.find((i) => i.kind === "exam")).toMatchObject({ title: "Exam at 08:00: Midterm", at: "2026-12-09T02:00:00.000Z" });
    expect(items.some((i) => i.title.includes("Submitted already") || i.title === "Far away")).toBe(false);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    expect(items.every((i, k) => k === 0 || items[k - 1].at <= i.at)).toBe(true);
  });
});
