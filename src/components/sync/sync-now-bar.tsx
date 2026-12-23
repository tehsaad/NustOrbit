"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, RefreshCw } from "lucide-react";
import manifest from "../../../extension/manifest.json";
import { Button } from "@/components/ui/button";
import { freshness } from "@/domain/freshness";
import { cn } from "@/lib/utils";
import { useSync } from "./sync-provider";

export type SourceState = { provider: string; name: string; status: string; lastSuccessAt: string | null; viaExtension: boolean };

const DOT: Record<string, string> = { never: "bg-muted-foreground/40", fresh: "bg-success", aging: "bg-warning", stale: "bg-destructive" };

/** "Sync now" with each source's last successful sync, ticking every minute. */
export function SyncNowBar({ sources }: { sources: SourceState[] }) {
  const { busy, syncNow, syncLms, extensionVersion } = useSync();
  const outdated = extensionVersion != null && olderThan(extensionVersion, manifest.version);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-dashed border-foreground/25 py-3 text-xs">
      <Button size="sm" onClick={syncNow} disabled={busy} aria-busy={busy}>
        <RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden="true" />
        {busy ? "Syncing…" : "Sync now"}
      </Button>
      <Button size="sm" variant="outline" onClick={syncLms} title="Opens the LMS in a tab; the Orbit extension syncs it from there">
        <ExternalLink className="size-3.5" aria-hidden="true" />
        Sync LMS
      </Button>
      {sources.length === 0 ? (
        <span className="text-muted-foreground">Connect Qalam or the LMS in Integrations to sync your records.</span>
      ) : (
        sources.map((s) => {
          const f = freshness(s.lastSuccessAt ? new Date(s.lastSuccessAt) : null, new Date(now));
          const problem = s.status === "NEEDS_REAUTH" ? "needs reconnecting" : s.status === "ERROR" ? "last sync failed" : null;
          return (
            <span key={s.provider} className="inline-flex items-center gap-1.5 text-muted-foreground" title={s.lastSuccessAt ?? undefined}>
              <span className={cn("size-1.5 rounded-full", problem ? "bg-destructive" : DOT[f.level])} aria-hidden="true" />
              <span className="font-medium text-foreground">{s.name}</span>
              {f.label.replace(/^Synced/, "synced").replace(/^Never synced/, "never synced")}
              {problem ? <span className="text-destructive">, {problem}</span> : null}
              {s.viaExtension ? <span>, via the extension</span> : null}
            </span>
          );
        })
      )}
      {outdated ? (
        <Link href="/integrations/extension" className="font-medium text-warning hover:underline">
          Update the Orbit extension ({extensionVersion} → {manifest.version})
        </Link>
      ) : null}
    </div>
  );
}

/** "1.2.0" < "1.4.0" */
export function olderThan(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y;
  }
  return false;
}
