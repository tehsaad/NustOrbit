"use client";

import { Loader2 } from "lucide-react";
import { useSync } from "@/components/sync/sync-provider";

/** Shows while Orbit is checking Qalam and the LMS in the background (see SyncProvider). */
export function AutoSync({ enabled }: { enabled: boolean }) {
  const { busy, manual } = useSync();
  if (!enabled || !busy || manual) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      <Loader2 className="size-3 animate-spin" /> Checking Qalam &amp; LMS…
    </span>
  );
}
