import { describe, expect, it } from "vitest";
import { cancelledOccurrence, codeFromBytes, displayCode, matchCourse, normalizeCode, postNotification, validatePost, CODE_ALPHABET } from "@/domain/class-hub";

const now = new Date("2026-12-12T10:00:00Z");
const h = (hours: number) => new Date(now.getTime() + hours * 3600_000);

describe("join codes", () => {
  it("makes 8 readable characters and accepts how students type them", () => {
    const code = codeFromBytes(new Uint8Array([0, 1, 2, 3, 30, 31, 200, 255]));
    expect(code).toHaveLength(8);
    for (const ch of code) expect(CODE_ALPHABET).toContain(ch);
    expect(normalizeCode(` ${displayCode(code).toLowerCase()} `)).toBe(code);
    expect(normalizeCode(`https://orbit.example/class?code=${code}`)).toBe(code);
    expect(normalizeCode("ABCD-EF2")).toBeNull();
    expect(normalizeCode("ABCD-EF0O")).toBeNull(); // 0 and O are never used
  });
});

describe("post validation", () => {
  it("needs real dates for classes, quizzes and tests, but not notices", () => {
    expect(validatePost({ kind: "NOTICE", title: "Lab manuals uploaded" }, now)).toEqual({});
    expect(validatePost({ kind: "QUIZ", title: "Quiz 3" }, now)).toHaveProperty("startsAt");
    expect(validatePost({ kind: "QUIZ", title: "Quiz 3", startsAt: h(30) }, now)).toEqual({});
    expect(validatePost({ kind: "MAKEUP", title: "Makeup", courseCode: "CS-212", startsAt: h(30) }, now)).toHaveProperty("endsAt");
    expect(validatePost({ kind: "MAKEUP", title: "Makeup", startsAt: h(30), endsAt: h(31) }, now)).toHaveProperty("courseCode");
    expect(validatePost({ kind: "MAKEUP", title: "Makeup", courseCode: "CS-212", startsAt: h(30), endsAt: h(29) }, now)).toHaveProperty("endsAt");
    expect(validatePost({ kind: "MAKEUP", title: "Makeup", courseCode: "CS-212", startsAt: h(30), endsAt: h(40) }, now)).toHaveProperty("endsAt");
    expect(validatePost({ kind: "TEST", title: "Mid", startsAt: h(-48) }, now)).toHaveProperty("startsAt");
    expect(validatePost({ kind: "TEST", title: "Mid", startsAt: h(24 * 200) }, now)).toHaveProperty("startsAt");
    expect(validatePost({ kind: "TEST", title: "x".repeat(121), startsAt: h(5) }, now)).toHaveProperty("title");
  });
});

describe("matching a post to a member's own data", () => {
  const courses = [
    { id: "c1", code: "CS-212", name: "Data Structures" },
    { id: "c2", code: null, name: "Linear Algebra" },
  ];
  it("matches by code ignoring spaces and dashes, then by name", () => {
    expect(matchCourse(courses, "cs 212")?.id).toBe("c1");
    expect(matchCourse(courses, "CS212", "whatever")?.id).toBe("c1");
    expect(matchCourse(courses, "MATH-101", "linear algebra")?.id).toBe("c2");
    expect(matchCourse(courses, "EE-101")).toBeNull();
  });

  it("finds the weekly class a cancellation is about", () => {
    // Monday 14 Dec 2026, 09:00–09:50 Karachi = 04:00–04:50 UTC.
    const slots = [
      { id: "s1", courseId: "c1", title: "DS", dayOfWeek: 1, startTime: "09:00", endTime: "09:50", timezone: "Asia/Karachi" },
      { id: "s2", courseId: "c2", title: "LA", dayOfWeek: 1, startTime: "10:00", endTime: "10:50", timezone: "Asia/Karachi" },
    ];
    const hit = cancelledOccurrence(slots, "c1", new Date("2026-12-14T04:00:00Z"), new Date("2026-12-14T04:50:00Z"));
    expect(hit).toEqual({ slotId: "s1", startsAt: new Date("2026-12-14T04:00:00Z"), endsAt: new Date("2026-12-14T04:50:00Z") });
    // CR typed a slightly different time: still the overlapping class.
    expect(cancelledOccurrence(slots, "c1", new Date("2026-12-14T04:10:00Z"), new Date("2026-12-14T05:00:00Z"))?.slotId).toBe("s1");
    expect(cancelledOccurrence(slots, "c1", new Date("2026-12-15T04:00:00Z"), new Date("2026-12-15T04:50:00Z"))).toBeNull();
    expect(cancelledOccurrence(slots, null, new Date("2026-12-14T04:00:00Z"), new Date("2026-12-14T04:50:00Z"))).toBeNull();
  });
});

describe("notifications", () => {
  it("says what, which course, when and where", () => {
    const n = postNotification("BSCS-14A", { kind: "MAKEUP", title: "Makeup for Monday", courseCode: "CS-212", startsAt: new Date("2026-12-14T04:00:00Z"), endsAt: new Date("2026-12-14T04:50:00Z"), room: "CR-12" }, "Asia/Karachi");
    expect(n.title).toBe("BSCS-14A: Makeup class · CS-212");
    expect(n.body).toBe("Makeup for Monday, Mon 14 Dec, 09:00–09:50, CR-12");
    expect(postNotification("BSCS-14A", { kind: "NOTICE", title: "Labs", body: "Bring manuals" }, "Asia/Karachi", true)).toEqual({ title: "BSCS-14A: Updated: Notice", body: "Labs. Bring manuals" });
  });
});
