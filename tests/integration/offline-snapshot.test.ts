import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { buildOfflineSnapshot } from "@/server/queries/offline-snapshot";
import { makeUser } from "./helpers";

describe("offline copy of the last synced data", () => {
  it("includes timetable, attendance, marks, pending work, exams, GPA and sync times, and nothing private beyond that", async () => {
    const userId = await makeUser("offline");
    await db.userPreference.update({ where: { userId }, data: { timezone: "Asia/Karachi", attendanceThresholdPct: 75 } });
    const now = new Date("2026-12-07T03:00:00Z");
    const h = (hours: number) => new Date(now.getTime() + hours * 3600_000);
    const synced = new Date("2026-12-07T01:00:00Z");
    await db.integrationConnection.create({ data: { userId, provider: "qalam", status: "ERROR", lastSuccessAt: synced, lastError: "timeout" } });
    await db.integrationConnection.create({ data: { userId, provider: "gmail", status: "CONNECTED", lastSuccessAt: synced } });
    const course = await db.course.create({ data: { userId, name: "Data Structures", code: "CS-212", creditHours: 3, term: "Fall 2026" } });
    await db.timetableEntry.create({ data: { userId, courseId: course.id, title: "Data Structures", dayOfWeek: 1, startTime: "10:00", endTime: "10:50", room: "CR-12" } });
    await db.timetableEntry.create({ data: { userId, title: "Old slot", dayOfWeek: 2, startTime: "09:00", endTime: "09:50", validUntil: h(-48) } });
    await db.attendanceRecord.createMany({
      data: [
        { userId, courseId: course.id, date: h(-72), status: "PRESENT" },
        { userId, courseId: course.id, date: h(-48), status: "PRESENT" },
        { userId, courseId: course.id, date: h(-24), status: "ABSENT" },
      ],
    });
    await db.assessment.create({ data: { userId, courseId: course.id, title: "Quiz 3", category: "QUIZ", obtainedMarks: 8, maxMarks: 10, classAverage: 6.5, heldAt: h(-24) } });
    await db.assignment.create({ data: { userId, courseId: course.id, title: "Lab 4", dueAt: h(30) } });
    await db.assignment.create({ data: { userId, title: "Ancient", dueAt: h(-24 * 40) } });
    await db.assignment.create({ data: { userId, title: "Maybe", dueAt: h(10), suggested: true } });
    await db.calendarEvent.create({ data: { userId, courseId: course.id, title: "Midterm", kind: "EXAM", startsAt: h(48), endsAt: h(50) } });
    await db.grade.create({ data: { userId, courseId: course.id, term: "Fall 2025", letter: "A", gradePoints: 4 } });
    await db.reminder.create({ data: { userId, title: "secret", remindAt: h(5) } });

    const s = await buildOfflineSnapshot(userId, now);
    expect(s.v).toBe(1);
    expect(s.tz).toBe("Asia/Karachi");
    expect(s.sources).toEqual([{ provider: "qalam", status: "ERROR", lastSuccessAt: synced.toISOString() }]);
    expect(s.timetable).toEqual([{ day: 1, start: "10:00", end: "10:50", title: "Data Structures", room: "CR-12", kind: "LECTURE" }]);
    expect(s.attendance).toEqual([{ course: "CS-212 Data Structures", attended: 2, total: 3, pct: 66.67, thresholdPct: 75 }]);
    expect(s.marks[0].items[0]).toMatchObject({ title: "Quiz 3", obtained: 8, max: 10, average: 6.5 });
    expect(s.assignments.map((a) => a.title)).toEqual(["Lab 4"]);
    expect(s.exams.map((e) => e.title)).toEqual(["Midterm"]);
    expect(s.gpa.cgpa).toBe(4);
    expect(JSON.stringify(s)).not.toContain("secret");
    expect(JSON.stringify(s)).not.toContain("example.test");
  });
});
