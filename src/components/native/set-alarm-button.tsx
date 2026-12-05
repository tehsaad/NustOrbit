"use client";

import { useSyncExternalStore } from "react";
import { AlarmClock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { alarmDay, isNativeApp, nativePlugin } from "@/lib/native";

const noop = () => () => {};

/**
 * "Set phone alarm" for a weekly class, shown only inside the Android app.
 * Uses Android's standard AlarmClock intent, so the alarm lives in the phone's
 * own Clock app (Samsung Clock included), repeating on the class's weekday.
 */
export function SetAlarmButton({ title, dayOfWeek, startTime, minutesBefore = 15 }: { title: string; dayOfWeek: number; startTime: string; minutesBefore?: number }) {
  const native = useSyncExternalStore(noop, isNativeApp, () => false);
  if (!native) return null;
  const [h, m] = startTime.split(":").map(Number);
  let total = h * 60 + m - minutesBefore;
  let day = dayOfWeek;
  if (total < 0) {
    total += 24 * 60;
    day = (day + 6) % 7;
  }
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label={`Set phone alarm for ${title}`}
      title={`Phone alarm ${minutesBefore} min before`}
      onClick={async () => {
        try {
          await nativePlugin("OrbitAlarm")?.setAlarm({ hour: Math.floor(total / 60), minute: total % 60, message: `${title} (Orbit)`, days: [alarmDay(day)] });
          toast.success("Alarm added to your Clock app");
        } catch {
          toast.error("Couldn't set the alarm on this phone.");
        }
      }}
    >
      <AlarmClock />
    </Button>
  );
}
