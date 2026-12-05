"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { syncIfStale } from "@/server/actions/activity";

/** Checks Qalam and the LMS for changes when Orbit opens (at most every 15 minutes). */
export function AutoSync({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!enabled || started.current) return;
    started.current = true;
    setBusy(true);
    syncIfStale()
      .then((r) => {
        if (r.newUpdates > 0) toast.success(`${r.newUpdates} new update${r.newUpdates > 1 ? "s" : ""} from Qalam/LMS`);
        if (r.synced.length) router.refresh();
      })
      .catch(() => {})
      .finally(() => setBusy(false));
  }, [enabled, router]);
  if (!busy) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      <Loader2 className="size-3 animate-spin" /> Checking Qalam &amp; LMS…
    </span>
  );
}
