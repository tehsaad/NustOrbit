import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { exchangeCode, issueAuthorizationCode, registerClient, validateAuthorizeRequest } from "@/server/oauth/core";
import { alertsText, assignmentsText, attendanceText, DEFAULT_CHARS, gpaText, marksText, materialText, notificationsText, overviewText, syncStatusText, timetableText, whatsNewText } from "@/server/mcp/tools";
import { POST, OPTIONS } from "@/app/api/mcp/route";
import { GET as protectedResource } from "@/app/api/oauth/discovery/protected-resource/route";
import { GET as authServer } from "@/app/api/oauth/discovery/authorization-server/route";
import { makeUser } from "./helpers";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const ENDPOINT = "http://localhost:3100/api/mcp";

async function tokenFor(userId: string): Promise<string> {
  const { client_id } = await registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
  const verifier = randomBytes(32).toString("base64url");
  const check = await validateAuthorizeRequest({ response_type: "code", client_id, redirect_uri: REDIRECT, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
  if (!check.ok) throw new Error("authorize failed");
  const code = new URL(await issueAuthorizationCode(userId, check.value)).searchParams.get("code")!;
  return (await exchangeCode({ code, client_id, redirect_uri: REDIRECT, code_verifier: verifier })).access_token;
}

let rpcId = 0;
async function rpc(token: string | null, method: string, params: Record<string, unknown> = {}) {
  const res = await POST(
    new Request(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "Mcp-Protocol-Version": "2025-06-18", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    }),
  );
  const raw = await res.text();
  const json = res.headers.get("content-type")?.includes("text/event-stream")
    ? JSON.parse(raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).at(-1) ?? "null")
    : raw
      ? JSON.parse(raw)
      : null;
  return { res, json };
}

const callText = async (token: string, name: string, args: Record<string, unknown> = {}) => {
  const { json } = await rpc(token, "tools/call", { name, arguments: args });
  return json.result.content[0].text as string;
};

/** A student with a course, a class every day, marks, attendance, assignments, updates and a grade. */
async function seedStudent(label: string, opts: { consent?: boolean } = {}) {
  const userId = await makeUser(label, opts);
  const c = await db.course.create({ data: { userId, name: `Data Structures ${label}`, code: "CS-212", creditHours: 4, source: "QALAM" } });
  for (const [title, obtained, max, weight, avg] of [
    ["Quiz 1", 8, 10, 10, 6],
    ["Midterm", 30, 50, 40, 35],
    ["Final", null, 100, 50, null],
  ] as const) {
    await db.assessment.create({ data: { userId, courseId: c.id, title, obtainedMarks: obtained, maxMarks: max, weightPct: weight, classAverage: avg, source: "QALAM" } });
  }
  for (let d = 0; d < 7; d++) await db.timetableEntry.create({ data: { userId, courseId: c.id, title: `Data Structures ${label}`, dayOfWeek: d, startTime: "10:00", endTime: "10:50", room: "CR-12", source: "QALAM" } });
  const soon = new Date(Date.now() + 2 * 86400_000);
  await db.assignment.create({ data: { userId, courseId: c.id, title: `Lab report ${label}`, dueAt: soon, universityStatus: "NOT_SUBMITTED", source: "LMS" } });
  await db.assignment.create({ data: { userId, courseId: c.id, title: `Old lab ${label}`, dueAt: new Date(Date.now() - 86400_000), universityStatus: "NOT_SUBMITTED", source: "LMS" } });
  await db.assignment.create({ data: { userId, courseId: c.id, title: `Handed in ${label}`, dueAt: new Date(Date.now() - 3 * 86400_000), universityStatus: "GRADED", obtainedMarks: 9, maxMarks: 10, source: "LMS" } });
  for (let i = 0; i < 10; i++) {
    await db.attendanceRecord.create({ data: { userId, courseId: c.id, date: new Date(Date.UTC(2026, 10, 1 + i)), status: i < 9 ? "PRESENT" : "ABSENT", source: "QALAM", externalId: `${label}-${i}` } });
  }
  await db.userPreference.update({ where: { userId }, data: { attendanceThresholdPct: 75 } });
  await db.activityEvent.create({ data: { userId, kind: "NEW_MARK", source: "QALAM", entityKey: `${label}-q1`, title: "CS-212 · New mark: Quiz 1", detail: "8/10 (80%) · class avg 6/10" } });
  await db.activityEvent.create({ data: { userId, kind: "SUBMISSION_CHANGED", source: "LMS", entityKey: `${label}-s`, title: "CS-212 · Lab 8 report" } });
  await db.grade.create({ data: { userId, courseId: c.id, term: "Fall 2026", letter: "B+", gradePoints: 3.5, source: "QALAM" } });
  return userId;
}

describe("MCP endpoint", () => {
  it("publishes discovery metadata and challenges requests without a token", async () => {
    const pr = await (await protectedResource()).json();
    expect(pr).toMatchObject({ resource: ENDPOINT, authorization_servers: ["http://localhost:3100"], scopes_supported: ["orbit:read", "orbit:plan"] });
    const as = await (await authServer()).json();
    expect(as).toMatchObject({ issuer: "http://localhost:3100", registration_endpoint: "http://localhost:3100/api/oauth/register", code_challenge_methods_supported: ["S256"] });

    const { res } = await rpc(null, "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('resource_metadata="http://localhost:3100/.well-known/oauth-protected-resource/api/mcp"');
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect((await rpc("orbit_at_not-a-real-token", "tools/list")).res.status).toBe(401);
    expect((await OPTIONS()).status).toBe(204);
  });

  it("lists seventeen read-only tools and three planning tools", async () => {
    const token = await tokenFor(await makeUser("mcp-list"));
    const { res, json } = await rpc(token, "tools/list");
    expect(res.status).toBe(200);
    const tools = json.result.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[];
    const read = tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name).sort();
    const plan = tools.filter((t) => t.annotations?.readOnlyHint === false).map((t) => t.name).sort();
    expect(read).toEqual(["get_alerts", "get_attendance", "get_class_posts", "get_course_info", "get_exams", "get_fees", "get_gpa", "get_marks", "get_new_material", "get_notices", "get_notifications", "get_overview", "get_sync_status", "get_timetable", "list_assignments", "list_tasks", "whats_new"]);
    expect(plan).toEqual(["add_reminder", "add_task", "complete_task"]);
  });

  it("lets Claude add and tick off tasks and set reminders only with the planning scope", async () => {
    const userId = await seedStudent("planner");
    const token = await tokenFor(userId);
    expect(await callText(token, "add_task", { title: "Revise trees", due: "2099-01-05 18:00", course: "CS-212", priority: "high" })).toMatch(/^Added to Orbit tasks: Revise trees \(CS-212\), due Mon 5 Jan, 18:00/);
    expect(await callText(token, "add_reminder", { title: "Start lab report", at: "2099-01-04 20:00" })).toMatch(/^Reminder set in Orbit for Sun 4 Jan, 20:00/);
    expect(await callText(token, "add_reminder", { title: "Past", at: "2000-01-01 10:00" })).toMatch(/already passed/);
    expect(await callText(token, "list_tasks")).toContain("- Revise trees (CS-212): due Mon 5 Jan, 18:00, high priority");
    expect(await callText(token, "complete_task", { title: "revise" })).toBe("Marked done: Revise trees. It counts towards today's streak.");
    expect(await db.task.findFirstOrThrow({ where: { userId } })).toMatchObject({ status: "DONE" });
    expect(await callText(token, "list_tasks")).toMatch(/^Streak: 1 day \(today done\)/);

    // A connection approved for reading only can't change anything.
    const { client_id } = await registerClient({ client_name: "Reader", redirect_uris: [REDIRECT] });
    const verifier = randomBytes(32).toString("base64url");
    const check = await validateAuthorizeRequest({ response_type: "code", client_id, redirect_uri: REDIRECT, scope: "orbit:read", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
    if (!check.ok) throw new Error("authorize failed");
    const code = new URL(await issueAuthorizationCode(userId, check.value)).searchParams.get("code")!;
    const readOnly = (await exchangeCode({ code, client_id, redirect_uri: REDIRECT, code_verifier: verifier })).access_token;
    expect(await callText(readOnly, "add_task", { title: "Nope" })).toMatch(/can only read Orbit/);
    expect(await db.task.count({ where: { userId, title: "Nope" } })).toBe(0);
  });

  it("gives scheduled check-ins only real, upcoming things", async () => {
    const userId = await seedStudent("alerts");
    const c = await db.course.findFirstOrThrow({ where: { userId } });
    await db.calendarEvent.create({ data: { userId, courseId: c.id, title: "Quiz 4", kind: "QUIZ", startsAt: new Date(Date.now() + 30 * 3600_000), endsAt: new Date(Date.now() + 31 * 3600_000), source: "LMS" } });
    await db.calendarEvent.create({ data: { userId, courseId: c.id, title: "Midterm", kind: "EXAM", startsAt: new Date(Date.now() + 20 * 86400_000), endsAt: new Date(Date.now() + 20 * 86400_000 + 3600_000), source: "MANUAL" } });
    const token = await tokenFor(userId);
    const alerts = await callText(token, "get_alerts");
    expect(alerts).toMatch(/- Quiz: Quiz 4 \(CS-212\)/);
    expect(alerts).toMatch(/- Deadline: Lab report alerts \(CS-212\)/);
    expect(alerts).toMatch(/1 assignment is overdue/);
    expect(alerts).not.toContain("Midterm");
    expect(await callText(token, "get_exams")).toMatch(/in (19|20|21) days: Midterm \(CS-212\)/);

    const empty = await tokenFor(await makeUser("alerts-empty"));
    expect(await callText(empty, "get_alerts")).toMatch(/Nothing needs the student's attention in this window. Don't send a message./);
  });

  it("returns no data until the student allows Orbit to store their records", async () => {
    const userId = await seedStudent("noconsent", { consent: false });
    const token = await tokenFor(userId);
    for (const name of ["get_overview", "list_assignments", "get_marks", "get_attendance", "get_timetable", "whats_new", "get_gpa", "get_alerts", "get_exams", "list_tasks"]) {
      const text = await callText(token, name);
      expect(text).toContain("Orbit isn't storing this student's academic records yet");
      expect(text).not.toContain("noconsent");
    }
  });

  it("answers only for the token's own student", async () => {
    const alice = await seedStudent("alice");
    await seedStudent("bob");
    const token = await tokenFor(alice);
    const all = (await Promise.all(["get_overview", "get_marks", "get_attendance", "get_timetable", "get_gpa"].map((n) => callText(token, n)))).join("\n");
    const assignments = await callText(token, "list_assignments", { filter: "all", userId: "ignored" });
    expect(all + assignments).toContain("alice");
    expect(all + assignments).not.toContain("bob");
  });

  it("rate-limits each student", async () => {
    const userId = await makeUser("mcp-rate");
    const token = await tokenFor(userId);
    await db.rateLimit.create({ data: { id: `rl-${userId}`, key: `mcp:${userId}`, count: 120, lastRequest: BigInt(Date.now()) } });
    const { res } = await rpc(token, "tools/list");
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("MCP tool answers", () => {
  it("summarise the seeded student", async () => {
    const userId = await seedStudent("carol");
    const overview = await overviewText(userId);
    expect(overview).toMatch(/Next deadline: Lab report carol \(CS-212\), due .*, not submitted\./);
    expect(overview).toMatch(/- 10:00–10:50 Data Structures carol, CR-12/);
    expect(overview).toContain("Due in the next 7 days: 1. Overdue: 1. Unseen updates (new marks or assignments): 1.");

    expect(await assignmentsText(userId, {})).toMatch(/^2 pending assignments/);
    expect(await assignmentsText(userId, { filter: "overdue" })).toContain("Old lab carol (CS-212): due ");
    expect(await assignmentsText(userId, { filter: "submitted" })).toContain("Handed in carol (CS-212): due ");
    expect(await assignmentsText(userId, { filter: "submitted" })).toContain("LMS: graded; marks 9/10");

    const marks = await marksText(userId, {});
    expect(marks).toBe("CS-212 Data Structures carol: you 64.0% weighted on 50% of the course graded; class average 68.0% vs your 64.0% on the same 2 assessments; 50% still to be graded, at most 82% possible.");
    expect(await marksText(userId, { course: "cs-212", detail: "full" })).toContain("  - Quiz 1: 8/10 (80.0%), weight 10%, class avg 6");
    expect(await marksText(userId, { course: "MATH" })).toBe('No course matches "MATH".');

    expect(await attendanceText(userId, {})).toBe("CS-212: 90.0% (9/10 attended), minimum 75%; can miss 2 more.");
    expect(await timetableText(userId, { day: "tomorrow" })).toMatch(/^\w{3} \d{1,2} \w{3}\n- 10:00–10:50 Data Structures carol, CR-12$/);
    expect((await timetableText(userId, { day: "week" })).match(/- 10:00/g)).toHaveLength(7);

    const news = await whatsNewText(userId, {});
    expect(news).toContain("(unseen): CS-212 · New mark: Quiz 1. 8/10 (80%) · class avg 6/10");
    expect(news).not.toContain("Lab 8 report");

    const gpa = await gpaText(userId, {});
    expect(gpa).toContain("Fall 2026: SGPA 3.50 over 4 credit hours.");
    expect(gpa).toContain("CGPA: 3.50 over 4 credit hours.");
    expect(gpa).toContain("the official CGPA is the one on the transcript");
  });

  it("cover LMS sections, Opens times, unknown status, material, the bell, sync status and Qalam category weights", async () => {
    const userId = await makeUser("mcp-new", {});
    const c = await db.course.create({ data: { userId, name: "Fundamentals of Programming", code: "CS-110", source: "QALAM" } });
    const day = 86400_000;
    await db.assignment.create({ data: { userId, courseId: c.id, title: "Lab 3 submission link for section D", section: "D", opensAt: new Date(Date.now() + 3600_000), dueAt: new Date(Date.now() + 10 * 3600_000), universityStatus: "NOT_SUBMITTED", source: "LMS", externalId: "a1" } });
    await db.assignment.create({ data: { userId, courseId: c.id, title: "Lab 1", dueAt: new Date(Date.now() - day), universityStatus: "UNKNOWN", source: "LMS", externalId: "a2" } });
    await db.assignment.create({ data: { userId, courseId: c.id, title: "Lab 2", dueAt: new Date(Date.now() - day), universityStatus: "NOT_SUBMITTED", source: "LMS", externalId: "a3" } });
    await db.assignment.create({ data: { userId, courseId: c.id, title: "Lab 0", dueAt: new Date(Date.now() - 2 * day), universityStatus: "SUBMITTED", source: "LMS", externalId: "a4" } });
    const list = await assignmentsText(userId, { filter: "all" });
    expect(list).toMatch(/Lab 3 submission link for section D \(CS-110\): opens .*; due .*; LMS: not submitted; not open yet; for section D/);
    expect(list).toMatch(/Lab 1 \(CS-110\): due .*; LMS: LMS status not checked yet; due date passed/);
    expect(list).toMatch(/Lab 2 \(CS-110\): due .*; LMS: not submitted; overdue/);
    expect(list).toMatch(/Lab 0 \(CS-110\): due .*; LMS: submitted$/m);
    const overdue = await assignmentsText(userId, { filter: "overdue" });
    expect(overdue).toContain("Lab 2");
    expect(overdue).not.toContain("Lab 1");
    expect(await alertsText(userId, { hours: 24 })).toMatch(/Deadline: Lab 3 submission link for section D \(CS-110\) due .*, not submitted yet \(submissions open .*\)\./);
    expect(await alertsText(userId, { hours: 1 })).toMatch(/Submission opens: Lab 3 submission link for section D \(CS-110\) opens .*, due /);

    // Qalam gradebook: items carry no weights, categories do (Quiz 10%: 2 items, one graded).
    await db.assessment.create({ data: { userId, courseId: c.id, title: "Quiz 1", categoryName: "Quiz", categoryWeightPct: 10, obtainedMarks: 8, maxMarks: 10, classAverage: 6, source: "QALAM", externalId: "q1" } });
    await db.assessment.create({ data: { userId, courseId: c.id, title: "Quiz 2", categoryName: "Quiz", categoryWeightPct: 10, maxMarks: 10, source: "QALAM", externalId: "q2" } });
    await db.assessment.create({ data: { userId, courseId: c.id, title: "Final", categoryName: "Final", categoryWeightPct: 90, maxMarks: 100, source: "QALAM", externalId: "f" } });
    const marks = await marksText(userId, { course: "CS-110" });
    expect(marks).toMatch(/^CS-110 Fundamentals of Programming: you 80\.0% weighted by Qalam's category weights on the 5% of the course graded \(4 of 5 points\); class average 60\.0% on the same graded share/);

    await db.activityEvent.create({ data: { userId, kind: "NEW_MATERIAL", source: "LMS", courseId: c.id, entityKey: "LMS:material:9", title: "CS-110: Lec-23 (PDF) added on the LMS", url: "https://lms.nust.edu.pk/mod/resource/view.php?id=9" } });
    await db.activityEvent.create({ data: { userId, kind: "NEW_NOTICE", source: "QALAM", entityKey: "n1", title: "Quiz on Monday", seenAt: new Date() } });
    expect(await materialText(userId, { course: "cs-110" })).toMatch(/\(unseen\): CS-110: Lec-23 \(PDF\) added on the LMS \(https:\/\/lms\.nust\.edu\.pk\/mod\/resource\/view\.php\?id=9\)/);
    expect(await materialText(userId, { course: "MATH" })).toBe('No course matches "MATH".');
    const onlyMaterial = await whatsNewText(userId, { kind: "material" });
    expect(onlyMaterial).toContain("Lec-23");
    expect(onlyMaterial).not.toContain("Quiz on Monday");

    const bell = await notificationsText(userId, {});
    expect(bell).toContain("1 unseen update.");
    expect(bell).toMatch(/Coming up:\n- Due in \d+h: Lab 3 submission link for section D/);
    expect(await notificationsText(userId, { unseenOnly: true })).not.toContain("Quiz on Monday");

    expect(await syncStatusText(userId)).toContain("aren't connected to Orbit yet");
    await db.integrationConnection.create({ data: { userId, provider: "qalam", status: "CONNECTED", lastSuccessAt: new Date(Date.now() - 20 * 60_000) } });
    await db.integrationConnection.create({ data: { userId, provider: "lms", status: "CONNECTED", config: { method: "extension" }, lastSuccessAt: null } });
    const sync = await syncStatusText(userId);
    expect(sync).toMatch(/- Qalam: synced 20m ago \(.*\)\./);
    expect(sync).toContain("- LMS: never synced; via the Orbit browser extension.");
    expect(await overviewText(userId)).toMatch(/Last synced: Qalam: synced 20m ago .* LMS: never synced/);
  });

  it("stay within about 1,500 tokens by default, even for a long history", async () => {
    const userId = await makeUser("mcp-big");
    const c = await db.course.create({ data: { userId, name: "Big course", code: "BIG-101" } });
    await db.assignment.createMany({ data: Array.from({ length: 200 }, (_, i) => ({ userId, courseId: c.id, title: `Assignment number ${i} with a fairly long descriptive title`, dueAt: new Date(Date.now() + (i + 1) * 3600_000), source: "LMS" as const })) });
    await db.assessment.createMany({ data: Array.from({ length: 600 }, (_, i) => ({ userId, courseId: c.id, title: `Quiz ${i}`, obtainedMarks: 5, maxMarks: 10, weightPct: 0.1, classAverage: 6, source: "QALAM" as const })) });
    const sized = [
      await assignmentsText(userId, { limit: 50 }),
      await assignmentsText(userId, { limit: 50, detail: "full" }),
      await marksText(userId, { detail: "full" }),
      await overviewText(userId),
    ];
    expect(sized[0].length).toBeLessThanOrEqual(DEFAULT_CHARS);
    expect(sized[2].length).toBeLessThanOrEqual(4 * DEFAULT_CHARS);
    expect(sized[2]).toMatch(/…and \d+ more lines not shown/);
    expect(sized.every((t) => t.length <= 4 * DEFAULT_CHARS)).toBe(true);
    // Nothing secret or internal leaks into answers.
    expect(sized.join("\n")).not.toMatch(/orbit_at_|password|cuid|userId/);
  });
});
