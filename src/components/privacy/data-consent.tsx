"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { allowDataStorage, declineDataStorage } from "@/server/actions/consent";
import type { ActionResult } from "@/lib/action-result";

function useConsentAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (action: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const r = await action();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        after?.();
        router.refresh();
      } else toast.error(r.error ?? "Something went wrong. Try again.");
    });
  return { pending, run };
}

/**
 * Asked once after sign-in, on the website and in the Android app: may Orbit
 * keep a copy of the student's university records? Orbit fetches nothing from
 * Qalam or the LMS until the answer is Allow.
 */
export function DataConsentDialog({ initiallyOpen }: { initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const { pending, run } = useConsentAction();
  return (
    <Dialog open={open}>
      <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Allow Orbit to store your academic records?</DialogTitle>
          <DialogDescription>
            Orbit works best when it keeps a copy of your records, so your dashboard opens instantly and you hear about new marks and assignments as soon as they&apos;re posted.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="font-semibold">What Orbit stores</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
              <li>Courses, timetable and attendance from Qalam</li>
              <li>Marks, class averages and results</li>
              <li>Assignments and submission status from the LMS</li>
            </ul>
          </div>
          <div>
            <p className="font-semibold">How it&apos;s protected</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
              <li>Your NUST login is encrypted and used only to fetch these records</li>
              <li>Your records are visible only to you and aren&apos;t shared</li>
              <li>You can stop this at any time in Settings</li>
            </ul>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">If you choose Not now, Orbit won&apos;t fetch or update your records, so your pages stay empty until you allow it.</p>
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => run(declineDataStorage, () => setOpen(false))}>
            Not now
          </Button>
          <Button disabled={pending} onClick={() => run(allowDataStorage, () => setOpen(false))}>
            Allow
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Allow / stop buttons for the Overview banner and Settings. */
export function DataConsentButton({ allowed, label }: { allowed: boolean; label?: string }) {
  const { pending, run } = useConsentAction();
  return allowed ? (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(declineDataStorage)}>
      {label ?? "Stop storing my records"}
    </Button>
  ) : (
    <Button size="sm" disabled={pending} onClick={() => run(allowDataStorage)}>
      {label ?? "Allow"}
    </Button>
  );
}
