import { describe, expect, it, vi } from "vitest";

const pushed: { userId: string; title: string; body?: string | null }[] = [];
vi.mock("@/server/notify/channels", () => ({
  sendReminderEmail: async () => ({ delivered: 0 }),
  sendPush: async (userId: string, p: { title: string; body?: string | null }) => {
    pushed.push({ userId, title: p.title, body: p.body });
    return { delivered: 1 };
  },
}));

const { db } = await import("@/server/db");
const hub = await import("@/server/class-hub");
const { classOccurrences } = await import("@/server/queries/schedule");
const { alertsText, classPostsText } = await import("@/server/mcp/tools");
const { nativeSchedule } = await import("@/server/queries/native-schedule");
const { makeUser } = await import("./helpers");

const idOf = (r: unknown) => (r as { data: { id: string } }).data.id;

const now = new Date();
const day = (n: number, hourUtc = 4) => {
  const d = new Date(now.getTime() + n * 86400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
};

async function setup() {
  const cr = await makeUser("hub-cr");
  const student = await makeUser("hub-student");
  const other = await makeUser("hub-other");
  const created = await hub.createHub(cr, { name: "BSCS-14A", section: "Fall 2026" });
  if (!created.ok) throw new Error(created.error);
  const hubId = idOf(created);
  const { joinCode } = await db.classHub.findUniqueOrThrow({ where: { id: hubId } });
  return { cr, student, other, hubId, joinCode };
}

describe("class hub", () => {
  it("lets students join with a code, and CR posts reach their timetable, calendar, alerts and Claude", async () => {
    const { cr, student, other, hubId, joinCode } = await setup();
    const course = await db.course.create({ data: { userId: student, name: "Data Structures", code: "CS-212" } });

    // Wrong code, then the code as students type it.
    expect((await hub.joinHub(student, "ZZZZ-ZZZZ")).ok).toBe(false);
    expect((await hub.joinHub(student, `${joinCode.slice(0, 4).toLowerCase()}-${joinCode.slice(4)}`)).ok).toBe(true);
    expect((await hub.joinHub(other, joinCode)).ok).toBe(true);

    // Members can't post.
    expect((await hub.savePost(student, hubId, { kind: "NOTICE", title: "Fake notice" })).ok).toBe(false);

    const quizAt = new Date(now.getTime() + 60 * 3600_000);
    const q = await hub.savePost(cr, hubId, { kind: "QUIZ", title: "Quiz 3", courseCode: "cs 212", startsAt: quizAt, room: "CR-12" });
    expect(q.ok).toBe(true);
    const makeupStart = new Date(now.getTime() + 20 * 3600_000);
    const m = await hub.savePost(cr, hubId, { kind: "MAKEUP", title: "Makeup for Monday", courseCode: "CS-212", startsAt: makeupStart, endsAt: new Date(makeupStart.getTime() + 50 * 60_000), room: "Lab 2" });
    expect(m.ok).toBe(true);
    await hub.savePost(cr, hubId, { kind: "NOTICE", title: "Bring lab manuals", body: "Tomorrow's lab needs them." });

    // Quiz on the calendar, linked to the student's own course, read-only.
    const ev = await db.calendarEvent.findFirstOrThrow({ where: { userId: student, source: "CLASS_HUB" } });
    expect(ev).toMatchObject({ kind: "QUIZ", courseId: course.id, readOnly: true, location: "CR-12" });
    expect(ev.startsAt.getTime()).toBe(quizAt.getTime());

    // Makeup class on the timetable.
    const occ = await classOccurrences(student, now, new Date(now.getTime() + 2 * 86400_000));
    expect(occ.find((o) => o.extra)).toMatchObject({ title: "Makeup class: CS-212", room: "Lab 2", courseId: course.id });

    // Pushed to members, not to the CR who posted.
    expect(pushed.filter((p) => p.userId === student).map((p) => p.title)).toEqual(["BSCS-14A: Quiz · cs 212", "BSCS-14A: Makeup class · CS-212", "BSCS-14A: Notice"]);
    expect(pushed.some((p) => p.userId === cr)).toBe(false);
    expect(await db.activityEvent.count({ where: { userId: student, kind: "CLASS_POST", notifiedAt: { not: null } } })).toBe(3);

    // Claude's connector and the Android schedule see the same dates.
    const alerts = await alertsText(student, { hours: 72 });
    expect(alerts).toContain("Quiz: Quiz 3 (cs 212)");
    expect(alerts).toContain("as the class representative posted");
    expect(alerts).toContain("Class representative notice in BSCS-14A: Bring lab manuals");
    expect(await classPostsText(student, {})).toContain("[BSCS-14A] Makeup class (CS-212): Makeup for Monday");
    const phone = await nativeSchedule(student);
    expect(phone.some((n) => n.kind === "class" && n.body.includes("Posted by your CR"))).toBe(true);
    expect(phone.some((n) => n.kind === "exam" && n.title.includes("Quiz 3"))).toBe(true);

    // Privacy: the member view has names and roles only.
    const view = (await hub.hubView(student, hubId))!;
    expect(view.hub.joinCode).toBeNull();
    expect(Object.keys(view.members[0]).sort()).toEqual(["id", "isMe", "name", "role"]);
    expect(JSON.stringify(view)).not.toContain("@example.test");
    expect(await hub.hubView((await makeUser("outsider")), hubId)).toBeNull();

    // Leaving takes the posts off the student's timetable and calendar.
    expect((await hub.leaveHub(student, hubId)).ok).toBe(true);
    expect(await db.calendarEvent.count({ where: { userId: student, source: "CLASS_HUB" } })).toBe(0);
    expect(await db.classSession.count({ where: { userId: student, source: "CLASS_HUB" } })).toBe(0);
    expect(await db.calendarEvent.count({ where: { userId: other, source: "CLASS_HUB" } })).toBe(1);

    // Rejoining backfills upcoming posts (no fresh notifications).
    const before = pushed.length;
    await hub.joinHub(student, joinCode);
    expect(await db.calendarEvent.count({ where: { userId: student, source: "CLASS_HUB" } })).toBe(1);
    expect(pushed.length).toBe(before);
  });

  it("cancels the member's own weekly class and moves copies when a post is edited", async () => {
    const { cr, student, hubId, joinCode } = await setup();
    const course = await db.course.create({ data: { userId: student, name: "Linear Algebra", code: "MATH-121" } });
    const target = day(3); // 04:00 UTC = 09:00 Karachi
    const dow = new Date(target.getTime() + 5 * 3600_000).getUTCDay();
    const slot = await db.timetableEntry.create({ data: { userId: student, courseId: course.id, title: "Linear Algebra", dayOfWeek: dow, startTime: "09:00", endTime: "09:50" } });
    await hub.joinHub(student, joinCode);
    const r = await hub.savePost(cr, hubId, { kind: "CANCELLED", title: "Sir is on leave", courseCode: "MATH-121", startsAt: target, endsAt: new Date(target.getTime() + 50 * 60_000) });
    expect(r.ok).toBe(true);
    const occ = await classOccurrences(student, day(2), day(5));
    expect(occ.find((o) => o.slotId === slot.id && o.startsAt.getTime() === target.getTime())?.status).toBe("CANCELLED");

    // Edit the post to a quiz: the cancellation goes, a quiz appears.
    await hub.savePost(cr, hubId, { id: idOf(r), kind: "QUIZ", title: "Quiz instead", courseCode: "MATH-121", startsAt: target });
    expect(await db.classSession.count({ where: { userId: student, source: "CLASS_HUB" } })).toBe(0);
    expect(await db.calendarEvent.count({ where: { userId: student, source: "CLASS_HUB", kind: "QUIZ" } })).toBe(1);

    // Deleting it removes it everywhere.
    expect((await hub.deletePost(cr, idOf(r))).ok).toBe(true);
    expect(await db.calendarEvent.count({ where: { userId: student, source: "CLASS_HUB" } })).toBe(0);
  });

  it("handles roles, removal, bans and reports", async () => {
    const { cr, student, other, hubId, joinCode } = await setup();
    const third = await makeUser("hub-third");
    const fourth = await makeUser("hub-fourth");
    for (const u of [student, other, third, fourth]) await hub.joinHub(u, joinCode);
    const memberId = async (u: string) => (await db.classMember.findUniqueOrThrow({ where: { hubId_userId: { hubId, userId: u } } })).id;

    // Only the main CR makes co-CRs; co-CRs can post and remove members, not CRs.
    expect((await hub.setRole(student, hubId, await memberId(other), "CO_CR")).ok).toBe(false);
    expect((await hub.setRole(cr, hubId, await memberId(student), "CO_CR")).ok).toBe(true);
    expect((await hub.savePost(student, hubId, { kind: "NOTICE", title: "Co-CR notice" })).ok).toBe(true);
    expect((await hub.removeMember(student, hubId, await memberId(cr))).ok).toBe(false);

    // Removed members are banned until a CR lets them back.
    expect((await hub.removeMember(student, hubId, await memberId(fourth))).ok).toBe(true);
    expect((await hub.joinHub(fourth, joinCode)).ok).toBe(false);
    await hub.liftBan(cr, hubId, fourth);
    expect((await hub.joinHub(fourth, joinCode)).ok).toBe(true);

    // Three reports hide a post and take it off calendars; the main CR can restore it.
    const quiz = await hub.savePost(cr, hubId, { kind: "QUIZ", title: "Suspicious quiz", startsAt: day(4) });
    const postId = idOf(quiz);
    expect(await db.calendarEvent.count({ where: { source: "CLASS_HUB", externalId: `hub:${postId}` } })).toBe(5);
    for (const u of [other, third, fourth]) await hub.reportPost(u, postId);
    expect((await db.classPost.findUniqueOrThrow({ where: { id: postId } })).hiddenAt).not.toBeNull();
    expect(await db.calendarEvent.count({ where: { source: "CLASS_HUB", externalId: `hub:${postId}` } })).toBe(0);
    expect((await hub.hubView(other, hubId))!.posts.some((p) => p.id === postId)).toBe(false);
    expect((await hub.restorePost(student, postId)).ok).toBe(false);
    expect((await hub.restorePost(cr, postId)).ok).toBe(true);
    expect(await db.calendarEvent.count({ where: { source: "CLASS_HUB", externalId: `hub:${postId}` } })).toBe(5);

    // New code stops the old one; closed joining refuses everyone.
    await hub.updateHub(cr, hubId, { newCode: true });
    const late = await makeUser("hub-late");
    expect((await hub.joinHub(late, joinCode)).ok).toBe(false);
    const fresh = (await db.classHub.findUniqueOrThrow({ where: { id: hubId } })).joinCode;
    await hub.updateHub(cr, hubId, { joinOpen: false });
    expect((await hub.joinHub(late, fresh)).ok).toBe(false);

    // The main CR can't leave without handing over; after handing over they can.
    expect((await hub.leaveHub(cr, hubId)).ok).toBe(false);
    expect((await hub.transferOwnership(cr, hubId, await memberId(student))).ok).toBe(true);
    expect((await hub.leaveHub(cr, hubId)).ok).toBe(true);

    // Deleting the hub removes every copy.
    expect((await hub.deleteHub(student, hubId)).ok).toBe(true);
    expect(await db.calendarEvent.count({ where: { source: "CLASS_HUB", externalId: `hub:${postId}` } })).toBe(0);
  });

  it("muted members get posts on their calendar but no notification", async () => {
    const { cr, student, hubId, joinCode } = await setup();
    await hub.joinHub(student, joinCode);
    await hub.setMuted(student, hubId, true);
    const before = pushed.length;
    await hub.savePost(cr, hubId, { kind: "TEST", title: "Midterm", startsAt: day(10) });
    expect(pushed.slice(before).some((p) => p.userId === student)).toBe(false);
    expect(await db.calendarEvent.count({ where: { userId: student, source: "CLASS_HUB", kind: "EXAM" } })).toBe(1);
  });
});
