import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { connectLmsWithNust, LMS_LOGIN_MISMATCH } from "@/server/auth/nust-signin";
import { importLmsData, LMS_APP_LOGIN_OFF, type LmsProvider } from "@/server/integrations/providers/lms";
import { makeUser } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("LMS after Sign in with NUST", () => {
  it("leaves a visible reason when the NUST login doesn't work on the LMS", async () => {
    const userId = await makeUser("lms-mismatch");
    const tried: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: URL | string, init: RequestInit) => {
      if (String(u).endsWith("/login/token.php")) tried.push(new URLSearchParams(String(init.body)).get("username")!);
      return new Response(JSON.stringify({ error: "Invalid login, please try again", errorcode: "invalidlogin" }), { status: 200 });
    }));
    expect(await connectLmsWithNust(userId, "name.bscs26seecs@seecs.edu.pk", "pw")).toBe(false);
    expect(tried).toEqual(["name.bscs26seecs@seecs.edu.pk", "name.bscs26seecs"]);
    const conn = await db.integrationConnection.findUniqueOrThrow({ where: { userId_provider: { userId, provider: "lms" } } });
    expect(conn).toMatchObject({ status: "DISCONNECTED", lastError: LMS_LOGIN_MISMATCH });
  });

  it("says when the LMS has app sign-in switched off (it signs in through AMS)", async () => {
    const userId = await makeUser("lms-ams");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([{ error: false, data: { enablewebservices: 1, enablemobilewebservice: 0 } }]), { status: 200 })));
    expect(await connectLmsWithNust(userId, "x.bscs26seecs@seecs.edu.pk", "pw")).toBe(false);
    const conn = await db.integrationConnection.findUniqueOrThrow({ where: { userId_provider: { userId, provider: "lms" } } });
    expect(conn.lastError).toBe(LMS_APP_LOGIN_OFF);
  });

  it("reports other LMS problems instead of the generic message", async () => {
    const userId = await makeUser("lms-blocked");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Web services must be enabled", errorcode: "enablewsdescription" }), { status: 200 })));
    await connectLmsWithNust(userId, "x@seecs.edu.pk", "pw");
    const conn = await db.integrationConnection.findUniqueOrThrow({ where: { userId_provider: { userId, provider: "lms" } } });
    expect(conn.lastError).toMatch(/couldn't be connected automatically: LMS: Web services must be enabled/);
  });
});

describe("LMS timeline + assignments", () => {
  it("merges an assignment's due event with the assignment instead of duplicating it", async () => {
    const userId = await makeUser("lms-dedupe");
    const due = new Date("2026-12-14T18:59:00Z");
    const provider: LmsProvider = {
      listCourses: async () => [{ externalId: "42", code: "CS-212", name: "Data Structures" }],
      listAssignments: async () => [
        { externalId: "ws-assign-7", courseExternalId: "42", title: "Lab 9", dueAt: due, url: "https://lms.example.edu/mod/assign/view.php?id=70", maxMarks: 10, submissionStatus: "SUBMITTED", submittedAt: new Date("2026-12-09T08:00:00Z"), grade: null },
      ],
      listDeadlines: async () => [
        // Moodle's timeline uses the same assignment (instance 7) for its due event.
        { externalId: "ws-assign-7", title: "Lab 9 is due", courseExternalId: "42", startsAt: due, endsAt: due, kind: "DEADLINE" },
        { externalId: "ws-event-99", title: "Lab 10 is due", courseExternalId: "42", startsAt: new Date("2026-12-15T18:59:00Z"), endsAt: new Date("2026-12-15T18:59:00Z"), kind: "DEADLINE" },
      ],
    } as unknown as LmsProvider;
    await importLmsData(userId, provider);
    await importLmsData(userId, provider);
    const rows = await db.assignment.findMany({ where: { userId }, orderBy: { dueAt: "asc" } });
    expect(rows.map((r) => [r.title, r.universityStatus])).toEqual([
      ["Lab 9", "SUBMITTED"],
      ["Lab 10", "UNKNOWN"],
    ]);
  });
});
