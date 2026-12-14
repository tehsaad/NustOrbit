"use client";

import { useRef } from "react";
import { SelectField, SubmitButton, TextAreaField, TextField, useFormAction } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { savePreferences } from "@/server/actions/schedule";
import { NUST_UG_PRESET } from "@/domain/gpa";

type Prefs = {
  timezone: string;
  attendanceThresholdPct: number | null;
  attendancePolicyNote: string | null;
  attendanceLateAs: string;
  attendanceLeaveAs: string;
  defaultTargetPct: number | null;
  weekStartsOn: number;
  defaultReminderMinutes: number;
  notifyPush: boolean;
  notifyEmail: boolean;
  weeklyDigest: boolean;
  classReflection: boolean;
  gradeScale: string | null;
  gradeScaleNote: string | null;
  gradeRepeatPolicy: string;
  lmsSection: string | null;
};

const ZONES = ["Asia/Karachi", "UTC", "Asia/Dubai", "Asia/Riyadh", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Asia/Kolkata", "Asia/Shanghai", "Australia/Sydney"];

export function PreferencesForm({ prefs, qalamSection }: { prefs: Prefs; qalamSection?: string | null }) {
  const { state, onSubmit, pending } = useFormAction(savePreferences);
  const scaleRef = useRef<HTMLTextAreaElement>(null);
  const zones = ZONES.includes(prefs.timezone) ? ZONES : [prefs.timezone, ...ZONES];
  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
      <SelectField label="Timezone" name="timezone" state={state} defaultValue={prefs.timezone} options={zones.map((z) => ({ value: z, label: z }))} />
      <SelectField
        label="Week starts on"
        name="weekStartsOn"
        state={state}
        defaultValue={String(prefs.weekStartsOn)}
        options={[
          { value: "1", label: "Monday" },
          { value: "0", label: "Sunday" },
          { value: "6", label: "Saturday" },
        ]}
      />
      <div className="sm:col-span-2">
        <h3 className="text-sm font-semibold">Attendance policy</h3>
        <p className="text-xs text-muted-foreground">
          Orbit doesn&apos;t assume a minimum attendance. Enter the threshold from your official academic regulations or course outline. Leave blank to hide
          allowance calculations.
        </p>
      </div>
      <TextField label="Minimum attendance (%)" name="attendanceThresholdPct" type="number" min={1} max={100} step="0.1" defaultValue={prefs.attendanceThresholdPct ?? ""} state={state} />
      <TextField label="Policy source (for your reference)" name="attendancePolicyNote" defaultValue={prefs.attendancePolicyNote ?? ""} placeholder="e.g. UG regulations 2024, §x" state={state} />
      <SelectField
        label="Late marks count as"
        name="attendanceLateAs"
        state={state}
        defaultValue={prefs.attendanceLateAs}
        options={[
          { value: "present", label: "Present" },
          { value: "absent", label: "Absent" },
        ]}
      />
      <SelectField
        label="Leave counts as"
        name="attendanceLeaveAs"
        state={state}
        defaultValue={prefs.attendanceLeaveAs}
        options={[
          { value: "absent", label: "Absent" },
          { value: "present", label: "Present" },
          { value: "excluded", label: "Excluded from total" },
        ]}
      />
      <div className="sm:col-span-2">
        <h3 className="text-sm font-semibold">Grade scale (for GPA)</h3>
        <p className="text-xs text-muted-foreground">
          Used only to turn a recorded letter grade into grade points; points you copy from a transcript always win, and percentages are never turned into
          letters. Check the preset against your own regulations or transcript before saving. Use <code>-</code> for grades with no points (W, I). Leave
          blank to turn this off.
        </p>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <TextAreaField
          ref={scaleRef}
          label="Letter = grade points"
          name="gradeScale"
          rows={2}
          defaultValue={prefs.gradeScale ?? ""}
          placeholder={NUST_UG_PRESET}
          state={state}
        />
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => {
            if (scaleRef.current) scaleRef.current.value = NUST_UG_PRESET;
          }}
        >
          Fill in the NUST undergraduate preset
        </Button>
      </div>
      <TextField label="Scale source (for your reference)" name="gradeScaleNote" defaultValue={prefs.gradeScaleNote ?? ""} placeholder="e.g. UG regulations, checked against my transcript" state={state} />
      <SelectField
        label="Repeated courses in CGPA"
        name="gradeRepeatPolicy"
        state={state}
        defaultValue={prefs.gradeRepeatPolicy}
        options={[
          { value: "latest", label: "Count the latest attempt" },
          { value: "best", label: "Count the best attempt" },
          { value: "all", label: "Count every attempt" },
        ]}
      />
      <div className="sm:col-span-2">
        <h3 className="text-sm font-semibold">Planning & reminders</h3>
      </div>
      <TextField
        label="Your section (LMS)"
        name="lmsSection"
        maxLength={1}
        defaultValue={prefs.lmsSection ?? ""}
        placeholder={qalamSection ? `${qalamSection} (from Qalam)` : "e.g. D"}
        hint={qalamSection ? `Orbit hides LMS submission links for other sections. Qalam says you're in section ${qalamSection}; set this only if that's wrong.` : "Orbit hides LMS submission links for other sections. Leave empty to use your Qalam section."}
        state={state}
      />
      <TextField label="Default course target (%)" name="defaultTargetPct" type="number" min={0} max={100} step="0.1" defaultValue={prefs.defaultTargetPct ?? ""} state={state} />
      <TextField label="Default alert before events (minutes)" name="defaultReminderMinutes" type="number" min={0} max={10080} defaultValue={prefs.defaultReminderMinutes} state={state} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="notifyPush" defaultChecked={prefs.notifyPush} className="size-4" /> Push notifications
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="notifyEmail" defaultChecked={prefs.notifyEmail} className="size-4" /> Email notifications (if configured)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="weeklyDigest" defaultChecked={prefs.weeklyDigest} className="size-4" /> Sunday 7 PM summary of the week ahead
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="classReflection" defaultChecked={prefs.classReflection} className="size-4" /> After each class, ask what I learnt (opens a note)
      </label>
      <div className="sm:col-span-2">
        <SubmitButton pending={pending}>Save preferences</SubmitButton>
      </div>
    </form>
  );
}
