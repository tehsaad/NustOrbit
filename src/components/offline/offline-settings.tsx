"use client";

import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { offlineCopyEnabled, readOfflineCopy, refreshOfflineCopy, setOfflineCopyEnabled } from "@/lib/offline-copy";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener("orbit-offline-change", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("orbit-offline-change", cb);
  };
};
const snapshot = () => `${offlineCopyEnabled() ? 1 : 0}|${readOfflineCopy()?.savedAt ?? ""}`;
const changed = () => window.dispatchEvent(new Event("orbit-offline-change"));

/** Settings: keep a copy of the last synced data on this device for offline use. */
export function OfflineSettings({ timezone }: { timezone: string }) {
  const state = useSyncExternalStore(subscribe, snapshot, () => "1|");
  const [busy, setBusy] = useState(false);
  const [on, savedAt] = [state.startsWith("1"), state.split("|")[1]];
  async function toggle(next: boolean) {
    setOfflineCopyEnabled(next);
    if (next) {
      setBusy(true);
      await refreshOfflineCopy(true);
      setBusy(false);
    }
    changed();
    toast.success(next ? "Saved for offline use on this device." : "Offline copy removed from this device.");
  }
  async function saveNow() {
    setBusy(true);
    const ok = await refreshOfflineCopy(true);
    setBusy(false);
    changed();
    if (!ok) toast.error("Couldn't save right now. Check your connection.");
  }
  const when = savedAt ? new Date(savedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: timezone }) : null;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center gap-3">
        <Switch id="offline-copy" checked={on} disabled={busy} onCheckedChange={toggle} />
        <Label htmlFor="offline-copy">Keep my last synced data on this device for offline use</Label>
      </div>
      <p className="text-xs text-muted-foreground">
        Your timetable, attendance, marks, assignments and exams open without internet, or when Orbit or Qalam is down, at{" "}
        <a href="/offline.html" className="text-primary hover:underline">
          the offline view
        </a>
        . It&apos;s removed when you sign out. Turn this off on a shared computer.
      </p>
      {on ? (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>{when ? `Last saved ${when}` : "Not saved yet"}</span>
          <Button size="sm" variant="ghost" onClick={saveNow} disabled={busy}>
            Save now
          </Button>
        </div>
      ) : null}
    </div>
  );
}
