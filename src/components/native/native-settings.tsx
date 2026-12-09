"use client";

import { useSyncExternalStore } from "react";
import { isNativeApp } from "@/lib/native";

const noop = () => () => {};

/** Phone-only: what the Android app notifies about. */
export function NativeSettings() {
  const native = useSyncExternalStore(noop, isNativeApp, () => false);
  if (!native) return null;
  return (
    <div className="space-y-2 text-sm">
      <p>This phone gets a notification when:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>new marks are uploaded or a mark changes</li>
        <li>a new assignment is uploaded</li>
        <li>an assignment you haven&apos;t submitted is due in 2 days</li>
        <li>a reminder you set yourself goes off</li>
      </ul>
      <p className="text-xs text-muted-foreground">Orbit doesn&apos;t send class or exam alerts. To silence Orbit, turn off its notifications in your phone&apos;s settings.</p>
    </div>
  );
}
