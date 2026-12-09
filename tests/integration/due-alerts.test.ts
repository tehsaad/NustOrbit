import { describe, expect, it, vi } from "vitest";

const sent: { userId: string; title: string; body: string; phones?: boolean }[] = [];
vi.mock("@/server/notify/channels", () => ({
  sendPush: async (userId: string, p: { title: string; body: string }, opts: { phones?: boolean } = {}) => {
    sent.push({ userId, title: p.title, body: p.body, phones: opts.phones });
    return { delivered: 1 };
  },
}));

const { db } = await import("@/server/db");
const { dispatchDueAlerts } = await import("@/server/notify/due-alerts");
const { makeUser } = await import("./helpers");

describe("due in 2 days alerts", () => {
  it("alerts once per unsubmitted assignment, two days before it's due", async () => {
    const now = new Date("2026-12-07T03:00:00Z");
    const h = (hours: number) => new Date(now.getTime() + hours * 3600_000);
    const userId = await makeUser("due");
    const quiet = await makeUser("due-no-consent", { consent: false });
    const course = await db.course.create({ data: { userId, name: "Operating Systems", code: "CS-250" } });
    const old = h(-24 * 7);
    const due = await db.assignment.create({ data: { userId, courseId: course.id, title: "Assignment 3", dueAt: h(47), createdAt: old } });
    const later = await db.assignment.create({ data: { userId, title: "Not yet", dueAt: h(50), createdAt: old } });
    const late = await db.assignment.create({ data: { userId, title: "Posted late", dueAt: h(30), createdAt: h(-1) } });
    const done = await db.assignment.create({ data: { userId, title: "Already in", dueAt: h(40), createdAt: old, universityStatus: "SUBMITTED" } });
    await db.assignment.create({ data: { userId: quiet, title: "No permission", dueAt: h(40), createdAt: old } });

    await dispatchDueAlerts(now);
    const mine = () => sent.filter((s) => s.userId === userId || s.userId === quiet);
    expect(mine()).toEqual([{ userId, title: "Due in 2 days: Assignment 3", body: "CS-250: due Wed 9 Dec, 07:00. Not submitted yet.", phones: false }]);

    const after = await db.assignment.findMany({ where: { id: { in: [due.id, later.id, late.id, done.id] } }, select: { title: true, dueAlertSentAt: true } });
    expect(Object.fromEntries(after.map((a) => [a.title, Boolean(a.dueAlertSentAt)]))).toEqual({ "Assignment 3": true, "Not yet": false, "Posted late": true, "Already in": true });

    // The next run (10 minutes later) sends nothing again.
    await dispatchDueAlerts(new Date(now.getTime() + 600_000));
    expect(mine()).toHaveLength(1);
  });
});
