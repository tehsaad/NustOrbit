import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { authenticateExtension, createExtensionToken, revokeExtensionToken } from "@/server/extension/tokens";
import { syncFromExtension } from "@/server/extension/sync";
import { importLmsData, MoodleCalendarFeedProvider, syncLms } from "@/server/integrations/providers/lms";
import { runSync } from "@/server/integrations/sync";
import { FEED, makeUser } from "./helpers";

const bearer = (t: string) => new Request("https://orbit.test/api/extension/sync", { method: "POST", headers: { authorization: `Bearer ${t}` } });

const payload = (over: Record<string, unknown> = {}) => ({
  version: 1,
  lmsHost: "lms.example.edu",
  courses: [
    { id: "812", code: "CS-212", name: "Data Structures" },
    { id: "790", code: "MATH-101", name: "Calculus II" },
  ],
  assignments: [
    { cmid: "4401", courseId: "812", title: "Lab 4", dueAt: "2026-11-10T19:00:00.000Z", status: "SUBMITTED", submittedAt: "2026-11-10T16:56:00.000Z", grade: null, maxMarks: null },
    { cmid: "4402", courseId: "812", title: "Assignment 2", dueAt: "2026-11-02T04:00:00.000Z", status: "SUBMITTED", grade: 8.5, maxMarks: 10 },
  ],
  grades: [{ itemId: "9001", courseId: "812", title: "Assignment 2", obtained: 8.5, max: 10, weightPct: 10 }],
  ics: FEED,
  ...over,
});

describe("browser extension pairing", () => {
  it("accepts only live tokens, stored hashed", async () => {
    const userId = await makeUser("ext-token");
    const token = await createExtensionToken(userId, "Orbit extension · Chrome");
    expect(token).toMatch(/^orbx_/);
    const row = await db.extensionToken.findFirstOrThrow({ where: { userId } });
    expect(row.tokenHash).not.toContain(token);
    expect((await authenticateExtension(bearer(token)))?.userId).toBe(userId);
    expect(await authenticateExtension(bearer("orbx_" + "x".repeat(43)))).toBeNull();
    expect(await authenticateExtension(new Request("https://orbit.test/"))).toBeNull();
    await revokeExtensionToken(userId, row.id);
    expect(await authenticateExtension(bearer(token))).toBeNull();
  });

  it("can't be revoked by another user", async () => {
    const a = await makeUser("ext-a");
    const b = await makeUser("ext-b");
    await createExtensionToken(a, "A");
    const row = await db.extensionToken.findFirstOrThrow({ where: { userId: a } });
    expect(await revokeExtensionToken(b, row.id)).toBe(false);
    expect(await db.extensionToken.count({ where: { userId: a } })).toBe(1);
  });
});

describe("extension sync", () => {
  it("imports assignments with submission status, merges calendar duplicates and is idempotent", async () => {
    const userId = await makeUser("ext-sync");
    const first = await syncFromExtension(userId, payload());
    expect(first.ok).toBe(true);
    const conn = await db.integrationConnection.findUniqueOrThrow({ where: { userId_provider: { userId, provider: "lms" } } });
    expect(conn.status).toBe("CONNECTED");
    expect(conn.config).toEqual({ method: "extension" });

    const assignments = await db.assignment.findMany({ where: { userId }, orderBy: { title: "asc" } });
    // "Lab 4 is due" in the calendar is the same item as the Lab 4 page: one row, calendar time.
    expect(assignments.map((a) => [a.title, a.externalId, a.universityStatus])).toEqual([
      ["Assignment 2", "web-assign-4402", "GRADED"],
      ["Lab 4", "web-assign-4401", "SUBMITTED"],
    ]);
    expect(assignments[1].dueAt?.toISOString()).toBe("2026-11-10T18:59:00.000Z");
    expect(assignments[0].obtainedMarks).toBe(8.5);
    expect(await db.submission.count({ where: { userId } })).toBe(2);
    expect(await db.calendarEvent.count({ where: { userId, kind: "QUIZ" } })).toBe(1);
    // The quiz's course (MATH-101) maps to the LMS course id, not a second course.
    expect(await db.course.count({ where: { userId } })).toBe(2);
    // Marks come only from Qalam, so LMS grades are not stored.
    expect(await db.assessment.count({ where: { userId } })).toBe(0);

    const again = await syncFromExtension(userId, payload());
    expect(again.ok && again.created).toBe(0);
    expect(await db.assignment.count({ where: { userId } })).toBe(2);
    expect(await db.course.count({ where: { userId } })).toBe(2);
  });

  it("takes over from a calendar-link sync without duplicating courses or deadlines", async () => {
    const userId = await makeUser("ext-migrate");
    await importLmsData(userId, new MoodleCalendarFeedProvider(async () => FEED));
    expect(await db.assignment.count({ where: { userId } })).toBe(1); // "Lab 4" under the calendar uid
    const r = await syncFromExtension(userId, payload());
    expect(r.ok).toBe(true);
    expect(await db.course.count({ where: { userId } })).toBe(2);
    const titles = (await db.assignment.findMany({ where: { userId } })).map((a) => a.externalId).sort();
    expect(titles).toEqual(["web-assign-4401", "web-assign-4402"]);
  });

  it("rejects data from other hosts, malformed payloads and floods", async () => {
    const userId = await makeUser("ext-reject");
    const host = await syncFromExtension(userId, payload({ lmsHost: "evil.example.com" }));
    expect(host.ok).toBe(false);
    const bad = await syncFromExtension(userId, payload({ assignments: [{ cmid: "x", courseId: "1", title: "t" }] }));
    expect(bad.ok === false && bad.httpStatus).toBe(400);
    for (let i = 0; i < 10; i++) await syncFromExtension(userId, payload());
    const flood = await syncFromExtension(userId, payload());
    expect(flood.ok === false && flood.httpStatus).toBe(429);
  });

  it("waits for the student's permission to store records", async () => {
    const userId = await makeUser("ext-consent", { consent: false });
    const r = await syncFromExtension(userId, payload());
    expect(r.ok === false && r.httpStatus).toBe(409);
    expect(await db.assignment.count({ where: { userId } })).toBe(0);
  });

  it("isn't polled by the server once it is extension-only", async () => {
    const userId = await makeUser("ext-cron");
    await syncFromExtension(userId, payload());
    const conn = await db.integrationConnection.findUniqueOrThrow({ where: { userId_provider: { userId, provider: "lms" } } });
    const r = await runSync(conn, "cron", syncLms);
    expect(r.status).toBe("FAILED");
    expect(r.error).toMatch(/browser extension/);
  });
});
