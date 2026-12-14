import { test, expect } from "@playwright/test";
import pg from "pg";
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { ADMIN, signIn } from "./helpers";
import { totp } from "./totp";

const DB = "postgresql://postgres:password@localhost:54329/orbit_test";

test.describe.configure({ mode: "serial" });

test("private routes redirect to sign-in and health exposes no private data", async ({ page, request }) => {
  await page.goto("/marks");
  await expect(page).toHaveURL(/\/sign-in$/);
  const health = await request.get("/api/health");
  expect(health.ok()).toBe(true);
  expect(Object.keys(await health.json()).sort()).toEqual(["database", "status", "time"]);
  expect((await request.get("/api/cron/sync")).status()).toBe(401);
  expect((await request.get("/api/export/backup")).status()).toBe(401);
});

/** University records come only from Qalam and the LMS, so tests put them straight into the database. */
async function seed(run: (q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>, userId: string) => Promise<void>) {
  const client = new pg.Client({ connectionString: DB });
  await client.connect();
  try {
    const { rows } = await client.query(`SELECT id FROM "user" WHERE email = $1`, [ADMIN.email]);
    await run((sql, params) => client.query(sql, params), rows[0].id);
  } finally {
    await client.end();
  }
}

function issueInvite(): string {
  const r = spawnSync("npx", ["tsx", "scripts/admin-invite.mts", "--email", ADMIN.email, "--base-url", "http://localhost:3100"], {
    env: { ...process.env, DATABASE_URL: DB, DATABASE_URL_UNPOOLED: DB },
    encoding: "utf8",
  });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

test("first account is created only through a one-time claim link", async ({ page, browser }) => {
  // No public setup route, and /claim without a link can't create anything.
  await page.goto("/sign-in");
  await expect(page.getByText("Orbit hasn't been set up yet.")).toBeVisible();
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/claim");
  await expect(page.getByText("Open your one-time setup link")).toBeVisible();

  // An expired link is rejected.
  const expired = issueInvite();
  const client = new pg.Client({ connectionString: DB });
  await client.connect();
  await client.query(`UPDATE verification SET "expiresAt" = '2000-01-01' WHERE identifier LIKE 'orbit-bootstrap:%'`);
  await client.end();
  await page.goto(expired);
  await page.getByLabel("Your name").fill(ADMIN.name);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByLabel("Confirm password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /invalid, expired or already used/ }).first()).toBeVisible();

  // A fresh link works once, strips the token from the address bar, and signs the owner in.
  const link = issueInvite();
  await page.goto(link);
  await expect(page).toHaveURL(/\/claim$/);
  await page.getByLabel("Your name").fill(ADMIN.name);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByLabel("Confirm password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/dashboard");
  // First visit: Orbit asks before keeping a copy of university records.
  const consent = page.getByRole("dialog", { name: "Allow Orbit to store your academic records?" });
  await expect(consent).toBeVisible();
  await expect(consent.getByText("Your NUST login is encrypted and used only to fetch these records")).toBeVisible();
  await consent.getByRole("button", { name: "Not now" }).click();
  await expect(consent).toBeHidden();
  await expect(page.getByRole("heading", { name: /Test/ })).toBeVisible();

  // Replaying the link in another browser finds bootstrap closed.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(link);
  await expect(otherPage.getByText("Setup is complete.")).toBeVisible();
  await other.close();

  // And the CLI refuses to issue more links.
  const again = spawnSync("npx", ["tsx", "scripts/admin-invite.mts", "--email", "x@example.test"], { env: { ...process.env, DATABASE_URL: DB, DATABASE_URL_UNPOOLED: DB }, encoding: "utf8" });
  expect(again.status).toBe(3);
});

test("sign-in rejects bad passwords with a generic message", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
});

test("overview shows onboarding, never sample data, and asks before storing records", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: /Test/ })).toBeVisible();
  // "Not now" snoozes the prompt; a banner offers to allow it instead.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Your semester isn't here yet")).toBeVisible();
  await expect(page.getByText("Gmail not available yet")).toBeVisible();
  await expect(page.getByText("No graded assessments yet.")).toBeVisible();
  await expect(page.getByText(/Sign in with NUST or connect Qalam\/LMS/)).toBeVisible();
  await expect(page.getByText("Nothing due in the next 7 days.")).toBeVisible();
  await expect(page.getByText("Orbit isn't fetching your records.")).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText("Orbit isn't fetching your records.")).toBeHidden();
  await page.goto("/settings");
  await expect(page.getByText("Orbit stores your academic records")).toBeVisible();
});

test("marks are read-only and show the class average", async ({ page }) => {
  await seed(async (q, userId) => {
    await q(`INSERT INTO "Course" (id, "userId", name, code, "creditHours", source, "updatedAt") VALUES ('e2e-dsa', $1, 'Data Structures', 'CS-212', 4, 'QALAM', now())`, [userId]);
    for (const [id, title, obtained, max, weight, avg] of [
      ["e2e-q1", "Quiz 1", 8, 10, 10, 6],
      ["e2e-mid", "Midterm", 30, 50, 40, 35],
      ["e2e-final", "Final", null, 100, 50, null],
    ]) {
      await q(`INSERT INTO "Assessment" (id, "userId", "courseId", title, "obtainedMarks", "maxMarks", "weightPct", "classAverage", source, "updatedAt") VALUES ($1, $2, 'e2e-dsa', $3, $4, $5, $6, $7, 'QALAM', now())`, [id, userId, title, obtained, max, weight, avg]);
    }
  });
  await signIn(page);
  const main = page.locator("#main");
  await page.goto("/marks");
  // 8/10*10 + 30/50*40 = 32 points of 50 graded -> 64%; the class: 6 + 28 = 34 of 50 -> 68%
  await expect(main.getByText("64.0%").first()).toBeVisible();
  await expect(main.getByText("32 pts")).toBeVisible();
  await expect(main.getByText("68.0%").first()).toBeVisible();
  await expect(main.getByText("on the 2 graded assessments only; you 64.0% on the same")).toBeVisible();
  // Nothing to add, edit or delete: marks belong to the teachers.
  await expect(main.getByRole("button", { name: /Add assessment|Record official grade|Delete|Edit/ })).toHaveCount(0);
  await main.getByLabel("Target course %").fill("80");
  await expect(main.getByText(/Average 96% across the remaining 50%/)).toBeVisible();

  // A Qalam course whose items have no weights: the card uses Qalam's category weights.
  await seed(async (q, userId) => {
    await q(`INSERT INTO "Course" (id, "userId", name, code, source, "updatedAt") VALUES ('e2e-calc', $1, 'Calculus', 'MATH-101', 'QALAM', now())`, [userId]);
    for (const [id, title, obtained, max, avg, cat, w] of [
      ["e2e-c-q1", "Quiz 1", 6, 10, 5, "Quiz", 20],
      ["e2e-c-q2", "Quiz 2", null, 10, null, "Quiz", 20],
      ["e2e-c-mid", "Mid", 30, 60, 36, "Mid Term", 30],
      ["e2e-c-fin", "Final", null, 100, null, "Final Term", 50],
    ]) {
      await q(`INSERT INTO "Assessment" (id, "userId", "courseId", title, "obtainedMarks", "maxMarks", "classAverage", "categoryName", "categoryWeightPct", source, "updatedAt") VALUES ($1, $2, 'e2e-calc', $3, $4, $5, $6, $7, $8, 'QALAM', now())`, [id, userId, title, obtained, max, avg, cat, w]);
    }
  });
  await page.goto("/marks");
  const calc = main.locator("section", { hasText: "MATH-101" });
  // Graded: half of Quiz (10) + Mid (30) = 40% of the course. You 6 + 15 = 21 pts -> 52.5%; class 5 + 18 = 23 -> 57.5%.
  await expect(calc.getByText("52.5%").first()).toBeVisible();
  await expect(calc.getByText("57.5%").first()).toBeVisible();
  await expect(calc.getByText(/on the same graded 40% only/)).toBeVisible();
  await expect(calc.getByText("21 pts")).toBeVisible();
  await expect(calc.getByText("60%", { exact: true })).toBeVisible();
  await calc.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/marks-categories.png" });
  await seed(async (q) => {
    await q(`DELETE FROM "Course" WHERE id = 'e2e-calc'`);
  });

  await page.goto("/courses");
  await expect(main.getByText("Class average", { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: /Add course|Archive/ })).toHaveCount(0);
});

test("overview has Sync now with last synced times, and the bell counts new updates", async ({ page }) => {
  await seed(async (q, userId) => {
    await q(`INSERT INTO "IntegrationConnection" (id, "userId", provider, status, "lastSuccessAt", "lastSyncAt", "updatedAt") VALUES ('e2e-qalam-conn', $1, 'qalam', 'PAUSED', now() - interval '2 hours', now() - interval '2 hours', now()) ON CONFLICT DO NOTHING`, [userId]);
    await q(`INSERT INTO "ActivityEvent" (id, "userId", kind, source, "entityKey", title, detail, url) VALUES ('e2e-ev1', $1, 'NEW_MARK', 'QALAM', 'QALAM:e2e1', 'CS-212 · New mark: Quiz 2', '9/10 (90%)', '/marks')`, [userId]);
    await q(`INSERT INTO "Assignment" (id, "userId", title, source, "externalId", "dueAt", "updatedAt") VALUES ('e2e-due1', $1, 'Lab report', 'LMS', 'e2e-due1', now() + interval '3 hours', now())`, [userId]);
  });
  await signIn(page);
  const main = page.locator("#main");
  await expect(main.getByRole("button", { name: "Sync now" })).toBeVisible();
  await expect(main.getByText(/Qalam/).first()).toBeVisible();
  await expect(main.getByText("Qalamsynced 2h ago", { exact: true })).toBeVisible();
  const bell = page.getByRole("button", { name: /Notifications, 2 unread/ }).last();
  await expect(bell).toBeVisible();
  await page.screenshot({ path: "test-results/overview-sync-bell.png" });
  await bell.click();
  const list = page.locator('[data-slot="popover-content"]');
  await expect(list.getByText("CS-212 · New mark: Quiz 2")).toBeVisible();
  await expect(list.getByText(/Due in [23]h: Lab report/)).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/bell-open.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Notifications" }).last()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Notifications" }).last()).toBeVisible();
  // Later tests expect Qalam not connected and their own assignments only.
  await seed(async (q) => {
    await q(`DELETE FROM "IntegrationConnection" WHERE id = 'e2e-qalam-conn'`);
    await q(`DELETE FROM "Assignment" WHERE id = 'e2e-due1'`);
    await q(`DELETE FROM "ActivityEvent" WHERE id = 'e2e-ev1'`);
  });
});

test("grade scale turns letters into SGPA/CGPA and powers the planner", async ({ page }) => {
  await signIn(page);
  // Scope to #main: while a page streams, a second copy of its content can briefly exist outside it.
  const main = page.locator("#main");
  await page.goto("/marks");
  await expect(main.getByText("Confirm a grade scale in Settings to project SGPA")).toBeVisible();

  await page.goto("/settings");
  await main.getByLabel("Letter = grade points").fill("A=4, B=3, nonsense");
  await main.getByRole("button", { name: "Save preferences" }).click();
  await expect(main.getByText(/should look like A=4.0/)).toBeVisible();
  await main.getByRole("button", { name: "Fill in the NUST undergraduate preset" }).click();
  await main.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved")).toBeVisible();

  // Qalam posts an official B+ (no grade points on the result card).
  await seed(async (q, userId) => {
    await q(`INSERT INTO "Grade" (id, "userId", "courseId", term, letter, source, "updatedAt") VALUES ('e2e-grade', $1, 'e2e-dsa', 'Fall 2026', 'B+', 'QALAM', now())`, [userId]);
  });
  await page.goto("/marks");

  // 4 cr × 3.5 from the confirmed scale
  await expect(main.getByText(/SGPA 3\.50/)).toBeVisible();
  await expect(main.getByText(/came from your confirmed scale/)).toBeVisible();
  await main.getByLabel("Target CGPA").fill("3.7");
  await main.getByLabel("Next credit hours").fill("18");
  // (3.7 × 22 − 14) / 18 = 3.744
  await expect(main.getByText(/An SGPA of 3\.74 over 18 credit hours/)).toBeVisible();
  await main.getByLabel("Target CGPA").fill("3.95");
  await expect(main.getByText(/above the maximum 4\.00/)).toBeVisible();

  await page.goto("/academics");
  await expect(main.getByText("3.50").first()).toBeVisible();
});

test("offline view shows the saved copy, and the CGPA lock hides GPA until a fingerprint check", async ({ page, context }) => {
  await signIn(page);
  const main = page.locator("#main");
  // Orbit saves the copy shortly after a page loads and registers the service worker when idle.
  await page.waitForFunction(() => Boolean(localStorage.getItem("orbit-offline-v1")), null, { timeout: 20_000 });
  await page.waitForFunction(async () => Boolean(await (await navigator.serviceWorker.ready) && (await caches.match("/offline.html"))), null, { timeout: 20_000 });

  await context.setOffline(true);
  await page.goto("/marks").catch(() => {});
  await expect(page.getByText("You're offline, so this is your saved copy.")).toBeVisible();
  await expect(page.getByText(/Saved on this device just now/)).toBeVisible();
  await expect(page.getByText(/CGPA 3\.50/)).toBeVisible();
  await context.setOffline(false);

  // A platform authenticator with fingerprint (user verification), like a phone or laptop sensor.
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasUserVerification: true, isUserVerified: true, hasResidentKey: true } });

  await page.goto("/settings");
  await main.getByLabel("Hide my CGPA and GPA on this device").click();
  await expect(page.getByText("CGPA locked. Use your fingerprint to see it.")).toBeVisible();

  await page.goto("/marks");
  await expect(main.getByText("Your CGPA and GPA are hidden on this device.").first()).toBeVisible();
  await expect(main.getByText(/SGPA 3\.50/)).toHaveCount(0);
  await main.getByRole("button", { name: "Unlock" }).first().click();
  await expect(main.getByText(/SGPA 3\.50/)).toBeVisible();

  // The offline view honours the lock too.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/offline.html");
  await expect(page.getByText("Hidden on this device.")).toBeVisible();
  await page.getByRole("button", { name: "Unlock with fingerprint" }).click();
  await expect(page.getByText(/CGPA 3\.50/)).toBeVisible();

  // Turning it off needs the same check; signing out removes the saved copy.
  await page.goto("/settings");
  await main.getByLabel("Hide my CGPA and GPA on this device").click();
  await expect(page.getByText("CGPA is shown again on this device.")).toBeVisible();
  await page.locator("aside").getByText(ADMIN.name).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  expect(await page.evaluate(() => localStorage.getItem("orbit-offline-v1"))).toBeNull();
});

test("Qalam card offers account sign-in with an explicit storage consent", async ({ page }) => {
  await signIn(page);
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Connect Qalam account" }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByLabel("Qalam username")).toBeVisible();
  await expect(d.getByLabel("Qalam password")).toBeVisible();
  const consent = d.getByRole("checkbox");
  await expect(consent).toHaveAttribute("required", "");
  await expect(d.getByText(/Store my Qalam login encrypted/)).toBeVisible();
  // Nothing is submitted here: the E2E server must never contact the real Qalam.
  await page.keyboard.press("Escape");
  // Records come only from Qalam itself: no hand-made CSV or calendar imports.
  await expect(page.getByRole("button", { name: /Import CSV|Import \.ics/ })).toHaveCount(0);
});

test("timetable and assignments are read-only; tasks and notes stay personal", async ({ page }) => {
  await seed(async (q, userId) => {
    await q(`INSERT INTO "TimetableEntry" (id, "userId", "courseId", title, "dayOfWeek", "startTime", "endTime", room, source, "updatedAt") VALUES ('e2e-slot', $1, 'e2e-dsa', 'Data Structures', 1, '10:00', '10:50', 'CR-12', 'QALAM', now())`, [userId]);
    await q(`INSERT INTO "Assignment" (id, "userId", "courseId", title, "dueAt", source, "updatedAt") VALUES ('e2e-lab1', $1, 'e2e-dsa', 'Lab report 1', '2030-01-15T18:59:00Z', 'LMS', now())`, [userId]);
  });
  await signIn(page);
  const main = page.locator("#main");
  await page.goto("/timetable");
  await expect(main.getByText("CR-12").first()).toBeVisible();
  await expect(main.getByRole("button", { name: /Add class|Remove|Mark cancelled/ })).toHaveCount(0);

  await page.goto("/assignments?filter=all");
  await expect(main.getByRole("heading", { name: "Lab report 1" })).toBeVisible();
  await expect(main.getByText("LMS status not checked yet")).toBeVisible();
  await expect(main.getByRole("button", { name: /Add assignment|Delete|Me:/ })).toHaveCount(0);

  await page.goto("/tasks");
  await page.getByRole("button", { name: "New task" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Task").fill("Read chapter 4");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Read chapter 4")).toBeVisible();
  await page.getByRole("button", { name: "Complete Read chapter 4" }).click();
  await expect(page.getByText("No open tasks")).toBeVisible();

  await page.goto("/notes");
  await page.getByRole("button", { name: "New note" }).first().click();
  await expect(page).toHaveURL(/\/notes\/.+/);
  await page.getByLabel("Title").fill("Lecture 5");
  await page.getByLabel("Note content").fill("# Heaps\n- insert is O(log n)");
  await expect(page.getByText(/Saved \d/)).toBeVisible({ timeout: 10_000 });
  await page.getByRole("tab", { name: "preview" }).click();
  await expect(page.getByRole("heading", { name: "Heaps" })).toBeVisible();
  await page.goto("/notes?q=heaps");
  await expect(page.getByText("Lecture 5")).toBeVisible();

  await page.goto("/notes/new");
  await expect(page).toHaveURL(/\/notes\/(?!new)[^/]+$/);
  await expect(page.getByLabel("Title").filter({ visible: true })).toHaveValue("Untitled");
});

test("streak, milestones and a focus session with lock-in", async ({ page }) => {
  await seed(async (q, userId) => {
    await q(`INSERT INTO "Assignment" (id, "userId", "courseId", title, "dueAt", source, "universityStatus", "updatedAt") VALUES ('e2e-lab2', $1, 'e2e-dsa', 'Lab report 2', '2030-01-20T18:59:00Z', 'LMS', 'NOT_SUBMITTED', now())`, [userId]);
  });
  await signIn(page);
  const main = page.locator("#main");
  // The streak counts the task finished in the earlier test.
  await page.goto("/tasks");
  await expect(main.getByText("Study streak")).toBeVisible();
  await expect(main.getByText(/^1 day/)).toBeVisible();

  await page.goto("/assignments?filter=all");
  await main.getByRole("button", { name: "Split into milestones" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Add to Tasks" }).click();
  await expect(page.getByText("3 milestones added to Tasks")).toBeVisible();
  await page.goto("/tasks");
  await expect(main.getByText(/^3\/3 Review, polish and submit: Lab report \d$/)).toBeVisible();

  await page.goto("/focus");
  await main.getByRole("button", { name: "15 min" }).click();
  await main.getByLabel("Working on").selectOption({ index: 1 });
  await main.getByRole("button", { name: /Start 15-minute lock-in/ }).click();
  await expect(main.getByText(/^1[45]:\d\d$/)).toBeVisible();
  // Leaving the tab (here: the window losing focus) stops the timer and shows a line to come back.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(main.getByText("You left the tab, so the timer stopped.")).toBeVisible();
  await expect(main.getByText(/lock-in · left 1×/)).toBeVisible();
  await main.getByRole("button", { name: "End early" }).click();
  await expect(main.getByText("ended early")).toBeVisible();
});

test("calendar event, reminder and conflict-free views render", async ({ page }) => {
  await signIn(page);
  await page.goto("/calendar?view=month");
  await page.getByRole("button", { name: "New reminder" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("What").fill("Start revision");
  await d.getByLabel("When").fill("2030-02-01T09:00");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Start revision").first()).toBeVisible();
  for (const v of ["day", "week", "month"]) {
    await page.goto(`/calendar?view=${v}`);
    await expect(page.getByRole("tab", { name: v })).toHaveAttribute("aria-selected", "true");
  }
});

test("class hub: a CR creates a class, shares the code and posts a quiz that lands on the calendar", async ({ page }) => {
  await signIn(page);
  await page.goto("/class");
  await expect(page.getByText("You're not in a class hub yet")).toBeVisible();
  await page.getByRole("button", { name: "Start a class hub" }).click();
  await page.getByLabel("Class name").fill("BSCS-14 A");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/class\/[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: "BSCS-14 A" })).toBeVisible();
  await expect(page.getByText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)).toBeVisible();

  await page.getByRole("button", { name: "New post" }).click();
  await page.getByLabel("What is it?").selectOption("QUIZ");
  await page.getByLabel("Title").fill("Quiz 3 on trees");
  await page.getByLabel("Course code").fill("CS-212");
  const d = new Date(Date.now() + 5 * 86400_000);
  await page.getByLabel("Date").fill(d.toISOString().slice(0, 10));
  await page.getByLabel("Starts").fill("10:00");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.getByText("Quiz 3 on trees")).toBeVisible();
  await page.screenshot({ path: "test-results/class-hub.png", fullPage: true });

  await page.goto(`/calendar?view=week&date=${d.toISOString().slice(0, 10)}`);
  await expect(page.getByText(/Quiz 3 on trees \(CS-212\)/).first()).toBeVisible();
});

test("there is no search button or search palette", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("button", { name: /Search/ })).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Claude connector: discovery, sign-in consent, token, a read-only tool call and disconnect", async ({ page, request }) => {
  // Discovery documents are public (served through rewrites, not redirected to sign-in).
  const pr = await (await request.get("/.well-known/oauth-protected-resource/api/mcp")).json();
  expect(pr.resource).toBe("http://localhost:3100/api/mcp");
  const as = await (await request.get("/.well-known/oauth-authorization-server")).json();
  expect(as.code_challenge_methods_supported).toEqual(["S256"]);
  const unauth = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  expect(unauth.status()).toBe(401);
  expect(unauth.headers()["www-authenticate"]).toContain("resource_metadata=");

  const reg = await request.post(as.registration_endpoint.replace("http://localhost:3100", ""), { data: { client_name: "Claude test", redirect_uris: ["http://localhost:3100/connector-callback"] } });
  expect(reg.status()).toBe(201);
  const { client_id } = await reg.json();
  const verifier = randomUUID() + randomUUID();
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const authorize = `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id, redirect_uri: "http://localhost:3100/connector-callback", code_challenge: challenge, code_challenge_method: "S256", state: "s1", scope: "orbit:read" })}`;

  // Signed out: sign-in first, then straight back to the consent screen.
  await page.goto(authorize);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Allow Claude test to use your Orbit data?" })).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.waitForURL(/\/connector-callback\?/);
  const back = new URL(page.url());
  expect(back.searchParams.get("state")).toBe("s1");

  const tok = await request.post("/api/oauth/token", { form: { grant_type: "authorization_code", code: back.searchParams.get("code")!, client_id, redirect_uri: "http://localhost:3100/connector-callback", code_verifier: verifier } });
  expect(tok.status()).toBe(200);
  const { access_token } = await tok.json();
  const call = await request.post("/api/mcp", {
    headers: { Authorization: `Bearer ${access_token}`, Accept: "application/json, text/event-stream", "Mcp-Protocol-Version": "2025-06-18" },
    data: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_marks", arguments: { course: "CS-212" } } },
  });
  expect(call.status()).toBe(200);
  const body = await call.text();
  expect(body).toContain("CS-212 Data Structures: you 64.0% weighted");

  await page.goto("/settings");
  const main = page.locator("#main");
  await expect(main.getByText("Claude test")).toBeVisible();
  await main.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(main.getByText("No apps can read your Orbit data.")).toBeVisible();
  const after = await request.post("/api/mcp", { headers: { Authorization: `Bearer ${access_token}` }, data: { jsonrpc: "2.0", id: 3, method: "tools/list" } });
  expect(after.status()).toBe(401);
});

test("another user's data is not reachable", async ({ page }) => {
  const client = new pg.Client({ connectionString: DB });
  await client.connect();
  const otherUser = randomUUID();
  const noteId = `other-${randomUUID()}`;
  await client.query(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, 'Other', $2, true, now(), now())`, [otherUser, `${otherUser}@example.test`]);
  await client.query(`INSERT INTO "Note" (id, "userId", title, content, "createdAt", "updatedAt") VALUES ($1, $2, 'Secret of other user', 'classified', now(), now())`, [noteId, otherUser]);
  await client.end();

  await signIn(page);
  // Streaming responses commit a 200 before notFound() runs, so assert on content.
  await page.goto(`/notes/${noteId}`);
  await expect(page.getByRole("heading", { name: "This page drifted out of orbit" })).toBeVisible();
  await expect(page.getByText("classified")).toHaveCount(0);
  await page.goto("/notes?q=Secret");
  await expect(page.getByText("Secret of other user")).toHaveCount(0);
  const backup = await page.request.get("/api/export/backup");
  expect(await backup.text()).not.toContain("classified");
});

test("sessions can be listed and revoked server-side", async ({ page, browser }) => {
  await signIn(page);
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage);

  await page.goto("/settings/security");
  await expect(page.locator("#main").getByText("This device")).toHaveCount(1);
  await page.getByRole("button", { name: "Sign out other sessions" }).click();
  await page.getByRole("button", { name: "Sign out others" }).click();
  await expect(page.getByText(/Signed out \d+ other session/)).toBeVisible();

  await otherPage.goto("/tasks");
  await expect(otherPage).toHaveURL(/\/sign-in$/);
  await other.close();

  // Sign out ends the current session too.
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /Test Student/ }).first().click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("TOTP two-step verification: enable, sign in with a code, disable", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/security");
  await page.getByLabel("Confirm with your password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Set up" }).click();
  const secret = (await page.locator("code").first().innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]+=*$/);
  await page.getByLabel("Verification code").fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText("Enabled. Sign-ins require a code")).toBeVisible();

  // Sign out, then sign in: the password step must lead to the code step.
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\/two-factor$/);
  await page.getByLabel("Code").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText("That code didn't work.")).toBeVisible();
  await page.getByLabel("Code").fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL("/dashboard");

  // Turn it off again so later tests can sign in with a password only.
  await page.goto("/settings/security");
  await page.getByLabel("Confirm with your password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Add a second step at sign-in")).toBeVisible();
});

test("landing page is public; signed-in visitors go to their dashboard", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("NUST");
  await expect(page.getByRole("link", { name: "Sign in with your NUST email" })).toBeAttached();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  await signIn(page);
  await page.goto("/");
  await expect(page).toHaveURL("/dashboard");
  await page.goto("/?landing");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("NUST");
});
