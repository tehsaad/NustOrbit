"use client";

import { useState, useSyncExternalStore } from "react";
import { isNativeApp } from "@/lib/native";
import { CLASS_ALERTS_KEY } from "./native-bridge";

const noop = () => () => {};

/** Phone-only settings, visible inside the Android app. Stored on the device. */
export function NativeSettings() {
  const native = useSyncExternalStore(noop, isNativeApp, () => false);
  const [classes, setClasses] = useState(() => typeof window !== "undefined" && localStorage.getItem(CLASS_ALERTS_KEY) !== "off");
  if (!native) return null;
  return (
    <div className="space-y-2 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-4"
          checked={classes}
          onChange={(e) => {
            setClasses(e.target.checked);
            localStorage.setItem(CLASS_ALERTS_KEY, e.target.checked ? "on" : "off");
            window.dispatchEvent(new Event("orbit:native-resync"));
          }}
        />
        Notify me 10 minutes before each class
      </label>
      <p className="text-xs text-muted-foreground">
        Reminders, deadlines and exams always notify, using your default alert time. To get a real alarm for a class, tap the alarm icon next to it on the Timetable page.
      </p>
    </div>
  );
}
