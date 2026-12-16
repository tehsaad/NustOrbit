import { describe, expect, it } from "vitest";
import { buildIcs, guessKind, parseIcs } from "@/domain/ics";

const SAMPLE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Synthetic//EN",
  "BEGIN:VEVENT",
  "UID:101@lms.example.edu",
  "SUMMARY:Lab Report 3 is due",
  "DTSTART:20261105T185900Z",
  "DTEND:20261105T185900Z",
  "CATEGORIES:CS-212",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:102@lms.example.edu",
  "SUMMARY:Quiz 2 opens",
  "DTSTART:20261106T040000Z",
  "DTEND:20261106T050000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ics", () => {
  it("parses events with stable uids and categories", () => {
    const evs = parseIcs(SAMPLE);
    expect(evs).toHaveLength(2);
    expect(evs[0]).toMatchObject({ uid: "101@lms.example.edu", kind: "DEADLINE", categories: ["CS-212"] });
    expect(evs[0].startsAt.toISOString()).toBe("2026-11-05T18:59:00.000Z");
    expect(evs[1].kind).toBe("QUIZ");
  });
  it("rejects non-calendar input", () => {
    expect(() => parseIcs("<html>login</html>")).toThrow(/iCalendar/);
  });
  it("round-trips an exported calendar with alarms and escaping", () => {
    const out = buildIcs([{ uid: "x1", title: "Exam; Physics, Hall 2", startsAt: new Date("2026-12-01T04:00:00Z"), endsAt: new Date("2026-12-01T07:00:00Z"), alarmMinutesBefore: 30 }]);
    expect(out).toContain("TRIGGER:-PT30M");
    expect(out).toContain("SUMMARY:Exam\; Physics\\, Hall 2");
    expect(parseIcs(out)[0].title).toBe("Exam; Physics, Hall 2");
  });
  it("guesses kinds from titles", () => {
    expect(guessKind("Midterm Exam")).toBe("EXAM");
    expect(guessKind("Lecture 4")).toBe("CLASS");
  });
});
