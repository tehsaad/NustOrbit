"use client";

import { useState, useSyncExternalStore } from "react";
import { EyeOff, Fingerprint, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { disableGpaLock, enableGpaLock, gpaLockSnapshot, METHOD_LABEL, relock, subscribeGpaLock, unlockGpa, type GpaLockMethod } from "@/lib/gpa-lock";
import { cn } from "@/lib/utils";

// "pending" on the server and during hydration, so a locked CGPA never flashes before the lock is read.
const useLockState = () => useSyncExternalStore(subscribeGpaLock, gpaLockSnapshot, () => "pending");

/**
 * Wraps anything that shows CGPA or GPA. With "Hide my CGPA" on for this
 * device, it shows a lock until the student unlocks (fingerprint where
 * available); the children aren't rendered until then.
 */
export function GpaGate({ children, compact = false, className }: { children: React.ReactNode; compact?: boolean; className?: string }) {
  const state = useLockState();
  const [busy, setBusy] = useState(false);
  if (state === "off" || state.endsWith(":open")) return <>{children}</>;
  if (state === "pending") return compact ? <span className={cn("text-muted-foreground", className)}>…</span> : <div className={cn("min-h-24", className)} aria-busy="true" />;
  const method = state as GpaLockMethod;
  async function open() {
    setBusy(true);
    const ok = await unlockGpa();
    setBusy(false);
    if (!ok) toast.error("Couldn't confirm it's you. Try again.");
  }
  const Icon = method === "tap" ? EyeOff : Fingerprint;
  if (compact) {
    return (
      <button type="button" onClick={open} disabled={busy} className={cn("inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground", className)} aria-label="Show CGPA">
        <Icon className="size-4" aria-hidden="true" />
        <span className="tracking-widest">•.••</span>
      </button>
    );
  }
  return (
    <div className={cn("flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center", className)}>
      <Lock className="size-5 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">Your CGPA and GPA are hidden on this device.</p>
      <Button size="sm" variant="outline" onClick={open} disabled={busy}>
        <Icon /> {method === "tap" ? "Show" : "Unlock"}
      </Button>
    </div>
  );
}

/** Settings: hide CGPA on this device, with the best lock it offers. */
export function GpaLockSettings() {
  const state = useLockState();
  const [busy, setBusy] = useState(false);
  const on = state !== "off" && state !== "pending";
  const method = on ? (state.split(":")[0] as GpaLockMethod) : null;
  async function toggle(next: boolean) {
    if (!next) {
      // Turning it off needs the same check as showing it.
      setBusy(true);
      const ok = await unlockGpa();
      setBusy(false);
      if (!ok) return toast.error("Couldn't confirm it's you.");
      disableGpaLock();
      return toast.success("CGPA is shown again on this device.");
    }
    setBusy(true);
    const used = await enableGpaLock();
    setBusy(false);
    if (!used) return toast.error("Lock not set up. Nothing changed.");
    toast.success(used === "tap" ? "CGPA hidden. Tap to show it." : "CGPA locked. Use your fingerprint to see it.");
  }
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center gap-3">
        <Switch id="gpa-lock" checked={on} disabled={busy || state === "pending"} onCheckedChange={toggle} />
        <Label htmlFor="gpa-lock">Hide my CGPA and GPA on this device</Label>
      </div>
      <p className="text-xs text-muted-foreground">
        {method
          ? `Showing them needs ${METHOD_LABEL[method]}. They stay open for 5 minutes, then lock again.`
          : "Useful when friends look at your phone. Orbit uses your fingerprint, face or screen lock where the device has one. This setting is per device."}
      </p>
      {state.endsWith(":open") ? (
        <Button size="sm" variant="ghost" onClick={relock}>
          <Lock /> Lock now
        </Button>
      ) : null}
    </div>
  );
}
