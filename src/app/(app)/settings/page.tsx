import type { Metadata } from "next";
import Link from "next/link";
import { Download, Shield } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { getPrefs } from "@/server/prefs";
import { PageHeader } from "@/components/page-header";
import { SectionCard } from "@/components/section-card";
import { Button } from "@/components/ui/button";
import { PreferencesForm } from "./preferences-form";
import { NativeSettings } from "@/components/native/native-settings";
import { NativeOnly } from "@/components/native/native-only";
import { AppearancePicker } from "@/components/theme/appearance-picker";
import { DataConsentButton } from "@/components/privacy/data-consent";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const prefs = await getPrefs(user.id);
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
          prefs={{
            timezone: prefs.timezone,
            attendanceThresholdPct: prefs.attendanceThresholdPct,
            attendancePolicyNote: prefs.attendancePolicyNote,
            attendanceLateAs: prefs.attendanceLateAs,
            attendanceLeaveAs: prefs.attendanceLeaveAs,
            defaultTargetPct: prefs.defaultTargetPct,
            weekStartsOn: prefs.weekStartsOn,
            defaultReminderMinutes: prefs.defaultReminderMinutes,
            notifyPush: prefs.notifyPush,
            notifyEmail: prefs.notifyEmail,
            gradeScale: prefs.gradeScale,
            gradeScaleNote: prefs.gradeScaleNote,
            gradeRepeatPolicy: prefs.gradeRepeatPolicy,
          }}
        />
      </SectionCard>
      <NativeOnly>
        <SectionCard title="Phone notifications">
          <NativeSettings />
        </SectionCard>
      </NativeOnly>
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
