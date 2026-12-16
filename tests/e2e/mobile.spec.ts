import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

// The emulated Pixel 7 is an Android phone, so Orbit offers its APK; keep that pop-up out of the other tests.
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith("APK pop-up")) return;
  await page.addInitScript(() => localStorage.setItem("orbit.getApp.snoozeUntil", String(Date.now() + 864e5)));
});

test("mobile bottom navigation and drawer", async ({ page }) => {
  await signIn(page);
  const quick = page.getByRole("navigation", { name: "Quick" });
  await expect(quick).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await quick.getByRole("link", { name: "Timetable" }).click();
  await expect(page).toHaveURL(/\/timetable$/);
  await expect(quick.getByRole("link", { name: "Timetable" })).toHaveAttribute("aria-current", "page");
  // A click that lands before hydration is a no-op, so retry until the drawer opens.
  await expect(async () => {
    await quick.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await page.getByRole("dialog").getByRole("link", { name: "Notes" }).click();
  await expect(page).toHaveURL(/\/notes$/);
  // No horizontal overflow at phone width.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("no page scrolls horizontally at phone width", async ({ page }) => {
  await signIn(page);
  for (const path of ["/dashboard", "/academics", "/courses", "/marks", "/assignments", "/attendance", "/timetable", "/calendar", "/calendar?view=month", "/tasks", "/notes", "/integrations", "/settings", "/settings/security"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(1);
  }
});

test("landing page fits a phone and reaches sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in with your NUST email" })).toBeAttached();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("APK pop-up offers the Android app once, and Not now hides it", async ({ page }) => {
  await page.route("**/api/app/latest", (route) =>
    route.fulfill({ json: { available: true, versionCode: 15, versionName: "1.0.15", apk: "https://github.com/tehsaad/NustOrbit/releases/download/android-latest/Orbit.apk", signer: null, signing: "release", builtAt: null } }),
  );
  await page.goto("/");
  const sheet = page.getByRole("dialog", { name: "Get the Orbit app" });
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await expect(sheet.getByRole("link", { name: "Download APK" })).toHaveAttribute("href", /Orbit\.apk$/);
  await sheet.getByRole("button", { name: "Not now" }).first().click();
  await expect(sheet).toBeHidden();
  await page.reload();
  await page.waitForTimeout(2000);
  await expect(sheet).toBeHidden();
});
