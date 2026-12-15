import { describe, expect, it } from "vitest";
import { ExtensionLmsProvider, extensionPayloadSchema } from "@/server/integrations/providers/lms-extension";
import { isOverdue, matchesFilter } from "@/domain/deadlines";

const ics = (summary: string, due: string, cat: string) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${summary.length}@lms\r\nSUMMARY:${summary}\r\nDTSTART:${due}\r\nDTEND:${due}\r\nCATEGORIES:${cat}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

const payload = (assignTitle: string, dueAt: string | null, calendar: string) =>
  extensionPayloadSchema.parse({
    version: 1,
    lmsHost: "lms.nust.edu.pk",
    courses: [{ id: "5", code: "CS-110-F'26 DE", name: "Programming" }],
    assignments: [{ cmid: "77", courseId: "5", title: assignTitle, dueAt, status: "SUBMITTED" }],
    grades: [],
    materials: [],
    ics: calendar,
  });

describe("extension LMS provider", () => {
  it("treats a calendar 'is due' event as the same item as the assignment, despite dashes and #", async () => {
    const p = new ExtensionLmsProvider(payload("Assignment #2 – Fundamental of Computer Programming", null, ics("Assignment 2 - Fundamental of Computer Programming is due", "20261214T185900Z", "CS-110-F'26 DE")));
    expect(await p.listDeadlines()).toEqual([]);
    const [a] = await p.listAssignments();
    expect(a.submissionStatus).toBe("SUBMITTED");
    expect(a.dueAt?.toISOString()).toBe("2026-12-14T18:59:00.000Z");
  });

  it("matches by the same due time in the course when the names differ", async () => {
    const p = new ExtensionLmsProvider(payload("Lab 7 link", "2026-12-10T12:00:00.000Z", ics("Lab submission section D is due", "20261210T120000Z", "CS-110-F'26 DE")));
    expect(await p.listDeadlines()).toEqual([]);
  });
});

describe("overdue", () => {
  const now = new Date("2026-12-15T05:00:00Z");
  const past = new Date("2026-12-14T18:59:00Z");
  it("isn't claimed for an LMS item whose submission status is unknown", () => {
    const a = { dueAt: past, universityStatus: "UNKNOWN" as const, personalStatus: "TODO" as const, source: "LMS" };
    expect(isOverdue(a, now)).toBe(false);
    expect(matchesFilter(a, "overdue", now, "Asia/Karachi")).toBe(false);
    expect(isOverdue({ ...a, universityStatus: "NOT_SUBMITTED" }, now)).toBe(true);
    expect(isOverdue({ ...a, source: "MANUAL" }, now)).toBe(true);
  });
});
