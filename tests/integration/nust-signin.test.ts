import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { verifyPassword } from "@/server/crypto/password";
import { getCredential } from "@/server/integrations/credentials";
import { runSync } from "@/server/integrations/sync";
import { syncQalam } from "@/server/integrations/providers/qalam-sync";
import { signInWithNust } from "@/server/auth/nust-signin";
import { nativeSchedule } from "@/server/queries/native-schedule";
import { fakeQalam, page } from "./fake-qalam";
import { setDataConsent } from "@/server/consent";

const LOGIN = "test.student@seecs.edu.pk";
let ipCounter = 0;
const freshHeaders = () => new Headers({ "x-forwarded-for": `10.9.0.${++ipCounter}`, "user-agent": "vitest" });

/** Session opener that checks the stored hash the way Better Auth would. */
function sessionStub() {
  const calls: { email: string; password: string }[] = [];
  const openSession = async (email: string, password: string) => {
    calls.push({ email, password });
    const user = await db.user.findUnique({ where: { email }, include: { accounts: true } });
    const hash = user?.accounts.find((a) => a.providerId === "credential")?.password;
    return hash && (await verifyPassword({ hash, password })) ? {} : null;
  };
  return { calls, openSession };
}

afterEach(() => {
  delete process.env.ORBIT_NUST_SIGNIN;
});

describe("Sign in with NUST", () => {
  it("can be switched off by the owner", async () => {
    process.env.ORBIT_NUST_SIGNIN = "off";
    const q = fakeQalam();
    const r = await signInWithNust({ login: LOGIN, password: "right", remember: true, headers: freshHeaders() }, { fetcher: q.fetcher, schedule: () => {}, ...sessionStub() });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/switched off/) });
    expect(q.log).toHaveLength(0);
  });

  it("lets any NUST student sign in, each with their own account", async () => {
    const s = sessionStub();
    for (const login of ["first.classmate@seecs.edu.pk", "second.classmate@student.nust.edu.pk"]) {
      const r = await signInWithNust({ login, password: "right", remember: true, headers: freshHeaders() }, { fetcher: fakeQalam().fetcher, schedule: () => {}, openSession: s.openSession });
      expect(r).toMatchObject({ ok: true });
      expect(await db.user.count({ where: { email: login } })).toBe(1);
    }
  });

  it("never contacts Qalam for something that isn't a NUST login", async () => {
    const q = fakeQalam();
    const r = await signInWithNust({ login: "someone@gmail.com", password: "right", remember: true, headers: freshHeaders() }, { fetcher: q.fetcher, schedule: () => {}, ...sessionStub() });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/NUST email/) });
    expect(q.log).toHaveLength(0);
  });

  it("verifies with Qalam, creates the account, stores the login for sync and opens a session", async () => {
    const q = fakeQalam();
    const s = sessionStub();
    const scheduled: (() => Promise<void>)[] = [];
    const r = await signInWithNust({ login: "Test.Student@SEECS.edu.pk", password: "right", remember: true, headers: freshHeaders() }, { fetcher: q.fetcher, schedule: (t) => scheduled.push(t), openSession: s.openSession });
    expect(r).toEqual({ ok: true, notice: undefined });
    expect(s.calls).toEqual([{ email: LOGIN, password: "right" }]);
    expect(scheduled).toHaveLength(1);

    const user = await db.user.findUniqueOrThrow({ where: { email: LOGIN } });
    expect(user.name).toBe("Test Student");
    const conn = await db.integrationConnection.findUniqueOrThrow({ where: { userId_provider: { userId: user.id, provider: "qalam" } } });
    expect(conn).toMatchObject({ status: "CONNECTED", accountLabel: LOGIN, lastSuccessAt: null });
    expect(JSON.parse((await getCredential(conn.id, "qalam_login"))!.value)).toEqual({ username: LOGIN, password: "right" });
    expect((await getCredential(conn.id, "session_cookie"))!.value).toBe("session_id=auth1");

    // Signing in again reuses the same account.
    await signInWithNust({ login: LOGIN, password: "right", remember: false, headers: freshHeaders() }, { fetcher: fakeQalam().fetcher, schedule: () => {}, openSession: s.openSession });
    expect(await db.user.count({ where: { email: LOGIN } })).toBe(1);
  });

  it("rejects a wrong password without creating anything, and rate-limits repeated failures", async () => {
    const headers = freshHeaders();
    for (let i = 0; i < 5; i++) {
      const r = await signInWithNust({ login: "wrong.pass@seecs.edu.pk", password: "nope", remember: true, headers }, { fetcher: fakeQalam().fetcher, schedule: () => {}, ...sessionStub() });
      expect(r).toEqual({ ok: false, error: "Incorrect NUST email or password." });
    }
    const q = fakeQalam();
    const limited = await signInWithNust({ login: "wrong.pass@seecs.edu.pk", password: "right", remember: true, headers }, { fetcher: q.fetcher, schedule: () => {}, ...sessionStub() });
    expect(limited).toEqual({ ok: false, error: expect.stringMatching(/Too many wrong passwords for this login/) });
    expect(q.log).toHaveLength(0);
    expect(await db.user.count({ where: { email: "wrong.pass@seecs.edu.pk" } })).toBe(0);

    // Someone else on the same network (same IP) isn't locked out by those failures.
    const friend = await signInWithNust({ login: "same.wifi@seecs.edu.pk", password: "right", remember: true, headers }, { fetcher: fakeQalam().fetcher, schedule: () => {}, ...sessionStub() });
    expect(friend).toMatchObject({ ok: true });
    // The audit log keeps a hash of the login, never the typed email.
    const failed = await db.auditEvent.findFirstOrThrow({ where: { action: "auth.nust.failed" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(failed.metadata)).not.toContain("wrong.pass");
  });

  it("still signs in with the last verified password while Qalam is down", async () => {
    const s = sessionStub();
    await signInWithNust({ login: "down.case@seecs.edu.pk", password: "right", remember: true, headers: freshHeaders() }, { fetcher: fakeQalam().fetcher, schedule: () => {}, openSession: s.openSession });
    const down = vi.fn(async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    const ok = await signInWithNust({ login: "down.case@seecs.edu.pk", password: "right", remember: true, headers: freshHeaders() }, { fetcher: down, schedule: () => {}, openSession: s.openSession });
    expect(ok.ok).toBe(true);
    const bad = await signInWithNust({ login: "down.case@seecs.edu.pk", password: "guess", remember: true, headers: freshHeaders() }, { fetcher: down, schedule: () => {}, openSession: s.openSession });
    expect(bad.ok).toBe(false);
  });
});

describe("What's new", () => {
  it("treats the first sync as the baseline and reports later changes with weightage", async () => {
    await signInWithNust({ login: "whats.new@seecs.edu.pk", password: "right", remember: true, headers: freshHeaders() }, { fetcher: fakeQalam().fetcher, schedule: () => {}, ...sessionStub() });
    const user = await db.user.findUniqueOrThrow({ where: { email: "whats.new@seecs.edu.pk" } });
    const conn = () => db.integrationConnection.findUniqueOrThrow({ where: { userId_provider: { userId: user.id, provider: "qalam" } } });

    let gradebook = page("gradebook.html");
    const q = fakeQalam({ override: (p) => (p.startsWith("/student/course/gradebook/") ? gradebook : undefined) });
    const sync = (c: Awaited<ReturnType<typeof conn>>) => runSync(c, "manual", (x) => syncQalam(x, q.fetcher));

    // Nothing is fetched until the student allows Orbit to store their records.
    expect(await sync(await conn())).toMatchObject({ status: "SKIPPED", error: expect.stringContaining("permission") });
    expect(await db.course.count({ where: { userId: user.id } })).toBe(0);
    await setDataConsent(user.id, true);

    expect((await sync(await conn())).status).toBe("SUCCESS");
    expect(await db.activityEvent.count({ where: { userId: user.id } })).toBe(0);

    // Quiz 3 gets marked: 7/10, class average 6.
    gradebook = gradebook.replace("<td>Quiz 3</td><td>10</td><td>0</td><td>0</td><td>0</td>", "<td>Quiz 3</td><td>10</td><td>7</td><td>6</td><td>70</td>");
    expect((await sync(await conn())).status).toBe("SUCCESS");
    const events = await db.activityEvent.findMany({ where: { userId: user.id }, orderBy: { title: "asc" } });
    expect(events.map((e) => [e.kind, e.title])).toEqual([
      ["NEW_MARK", "CS-212 · New mark: Quiz 3"],
      ["NEW_MARK", "MATH-121 · New mark: Quiz 3"],
    ]);
    // 8+6+7 of 30 at equal weights reproduces Qalam's 7.00% category total, so weightage is known.
    expect(events[0].detail).toBe("7/10 (70%) · weight 3.33% → 2.33 of 3.33 course points · class avg 6/10");

    // A sync with no changes adds nothing.
    await sync(await conn());
    expect(await db.activityEvent.count({ where: { userId: user.id } })).toBe(2);

    // The Android app gets unseen updates as immediate notifications.
    const items = await nativeSchedule(user.id);
    expect(items.filter((i) => i.kind === "update").map((i) => i.title).sort()).toEqual(["CS-212 · New mark: Quiz 3", "MATH-121 · New mark: Quiz 3"]);
  });
});
