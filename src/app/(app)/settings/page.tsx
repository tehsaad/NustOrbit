import type { Metadata } from "next";
import Link from "next/link";
import { Download, Shield } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { getPrefs } from "@/server/prefs";
import { PageHeader } from "@/components/page-header";
import { SectionCard } from "@/components/section-card";
import { Button } from "@/components/ui/button";
import { PreferencesForm } from "./preferences-form";
import { db } from "@/server/db";
import { parseQalamSection, sectionForCourse } from "@/domain/lms-section";
import { NativeSettings } from "@/components/native/native-settings";
import { NativeOnly } from "@/components/native/native-only";
import { GpaLockSettings } from "@/components/privacy/gpa-lock";
import { OfflineSettings } from "@/components/offline/offline-settings";
import { AppearancePicker } from "@/components/theme/appearance-picker";
import { DataConsentButton } from "@/components/privacy/data-consent";
import { ConfirmAction } from "@/components/forms";
import { listConnectedApps } from "@/server/oauth/core";
import { disconnectConnectedApp } from "@/server/actions/connected-apps";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const [prefs, apps, classes] = await Promise.all([
    getPrefs(user.id),
    listConnectedApps(user.id),
    db.timetableEntry.findMany({ where: { userId: user.id, source: "QALAM", section: { not: null } }, select: { section: true } }),
  ]);
  const qalamSection = sectionForCourse({}, classes.map((c) => parseQalamSection(c.section)), null);
  const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: prefs.timezone });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/security">
              <Shield /> Security & sessions
            </Link>
          </Button>
        }
      />
      <SectionCard title="Appearance">
        <AppearancePicker />
      </SectionCard>
      <SectionCard title="Preferences">
        <PreferencesForm
          qalamSection={qalamSection}
          prefs={{
            timezone: prefs.timezone,
            lmsSection: prefs.lmsSection,
            attendanceThresholdPct: prefs.attendanceThresholdPct,
            attendancePolicyNote: prefs.attendancePolicyNote,
            attendanceLateAs: prefs.attendanceLateAs,
            attendanceLeaveAs: prefs.attendanceLeaveAs,
            defaultTargetPct: prefs.defaultTargetPct,
            weekStartsOn: prefs.weekStartsOn,
            defaultReminderMinutes: prefs.defaultReminderMinutes,
            notifyPush: prefs.notifyPush,
            notifyEmail: prefs.notifyEmail,
            weeklyDigest: prefs.weeklyDigest,
            classReflection: prefs.classReflection,
            gradeScale: prefs.gradeScale,
            gradeScaleNote: prefs.gradeScaleNote,
            gradeRepeatPolicy: prefs.gradeRepeatPolicy,
          }}
        />
      </SectionCard>
      <SectionCard title="Privacy on this device">
        <div className="space-y-5">
          <GpaLockSettings />
          <OfflineSettings timezone={prefs.timezone} />
        </div>
      </SectionCard>
      <NativeOnly>
        <SectionCard title="Phone notifications">
          <NativeSettings />
        </SectionCard>
      </NativeOnly>
      <SectionCard title="Connected apps">
        {apps.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No apps can read your Orbit data. To use Orbit from Claude, add a custom connector with the address <code className="text-xs">{"https://nustorbit.vercel.app/api/mcp"}</code>.
          </p>
        ) : (
          <ul className="divide-y text-sm">
            {apps.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{a.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    Can use your Orbit data, allowed {day(a.createdAt)}
                    {a.lastUsedAt ? `, last used ${day(a.lastUsedAt)}` : ""}
                  </span>
                </span>
                <ConfirmAction
                  action={disconnectConnectedApp}
                  hidden={{ id: a.id }}
                  title={`Disconnect ${a.name}?`}
                  description="It stops being able to read your Orbit data right away. You can connect it again later."
                  confirmLabel="Disconnect"
                  trigger={
                    <Button size="sm" variant="outline">
                      Disconnect
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      <SectionCard title="Reminders from Claude (iPhone, Android and web)">
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            No Android app needed: Claude can check Orbit for you and message you. Add Orbit as a connector in Claude (Settings → Connectors → Add custom connector, address{" "}
            <code className="text-xs">{"https://nustorbit.vercel.app/api/mcp"}</code>), choose Allow, then either:
          </p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>
              <span className="text-foreground">Claude scheduled task (free):</span> create a scheduled task that runs every day, with the prompt below.
            </li>
            <li>
              <span className="text-foreground">Claude Duet:</span> connect Orbit there and paste the same prompt; Duet checks it on its regular rounds.
            </li>
          </ul>
          <pre className="select-all whitespace-pre-wrap rounded-xl border bg-muted/40 p-3 text-xs">
            {
              "Every day at 8 AM and 8 PM, use the Orbit connector's get_alerts tool. If it lists anything, send me a short message with each quiz, exam, deadline, reminder and task, soonest first. If it says nothing needs attention, don't message me."
            }
          </pre>
          <p className="text-[11px] text-muted-foreground">Claude can also add tasks and reminders for you (&ldquo;remind me Sunday at 9 PM to start the lab report&rdquo;). Everything it reads is your own Orbit data; it can&apos;t change marks or anything on Qalam or the LMS.</p>
        </div>
      </SectionCard>
      <SectionCard title="Your data">
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border p-3">
          <p className="min-w-0 flex-1 text-sm">
            {prefs.dataConsentAt ? (
              <>
                <span className="font-semibold">Orbit stores your academic records</span>
                <span className="text-muted-foreground"> (allowed {prefs.dataConsentAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: prefs.timezone })}). Stopping pauses fetching from Qalam and the LMS.</span>
              </>
            ) : (
              <>
                <span className="font-semibold">Orbit isn&apos;t storing your academic records.</span>
                <span className="text-muted-foreground"> Allow it to fetch your marks, attendance, timetable and assignments.</span>
              </>
            )}
          </p>
          <DataConsentButton allowed={Boolean(prefs.dataConsentAt)} />
        </div>
        <p className="mb-3 text-sm text-muted-foreground">Download everything Orbit stores for you. Integration credentials are never included.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href="/api/export/backup">
              <Download /> Full backup (JSON)
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href="/api/export/backup?scope=notes&format=md">
              <Download /> Notes (Markdown)
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href="/api/export/ics">
              <Download /> Upcoming items (.ics)
            </a>
          </Button>
        </div>
      </SectionCard>
      <p className="text-xs text-muted-foreground">Orbit is an independent student-built tool and is not an official NUST application.</p>
    </div>
  );
}
