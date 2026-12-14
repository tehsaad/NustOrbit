"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { freshness } from "@/domain/freshness";
import { cn } from "@/lib/utils";
import { useSync } from "./sync-provider";

export type SourceState = { provider: string; name: string; status: string; lastSuccessAt: string | null; viaExtension: boolean };

const DOT: Record<string, string> = { never: "bg-muted-foreground/40", fresh: "bg-success", aging: "bg-warning", stale: "bg-destructive" };

/** "Sync now" with each source's last successful sync, ticking every minute. */
export function SyncNowBar({ sources }: { sources: SourceState[] }) {
  const { busy, syncNow } = useSync();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-card/60 px-4 py-2.5 text-xs">
      <Button size="sm" onClick={syncNow} disabled={busy} aria-busy={busy}>
        <RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden="true" />
        {busy ? "Syncing…" : "Sync now"}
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
    </div>
  );
}
