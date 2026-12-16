"use client";

import { useSync } from "@/components/sync/sync-provider";
import Link from "next/link";
import { CheckCircle2, CircleDashed, ExternalLink, KeyRound, Link2, LogIn, Puzzle, RefreshCw, ShieldAlert, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog, TextField, useFormAction } from "@/components/forms";
import { connectLmsFeed, connectLmsLogin, connectLmsToken, connectQalamLogin, disconnectIntegration, syncNow } from "@/server/actions/integrations";
import type { ProviderDefinition } from "@/server/integrations/registry";
import { freshness } from "@/domain/freshness";
import { cn } from "@/lib/utils";
import { PushToggle } from "@/components/push-toggle";

type Conn = {
  status: string;
  accountLabel: string | null;
  grantedScopes: string[];
  lastSuccessAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  credentialKinds: string[];
  config: Record<string, unknown> | null;
};

type Run = { id: string; status: string; trigger: string; startedAt: string; created: number; updated: number; error: string | null };

const AVAIL: Record<string, { label: string; className: string }> = {
  available: { label: "Available", className: "bg-success/15 text-success" },
  "needs-configuration": { label: "Needs server config", className: "bg-warning/15 text-warning" },
};

function StatusLine({ conn }: { conn: Conn | null }) {
  if (!conn || conn.status === "DISCONNECTED") {
    if (conn?.lastSuccessAt) return <span className="text-xs text-muted-foreground">Last import {freshness(new Date(conn.lastSuccessAt), new Date()).label.replace("Synced ", "")}</span>;
    return <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><CircleDashed className="size-3.5" /> Not connected</span>;
  }
  if (conn.status === "NEEDS_REAUTH") return <span className="flex items-center gap-1.5 text-xs text-destructive"><ShieldAlert className="size-3.5" /> Needs reconnecting — sync paused</span>;
  if (conn.status === "ERROR") return <span className="flex items-center gap-1.5 text-xs text-destructive"><ShieldAlert className="size-3.5" /> Last sync failed</span>;
  const f = freshness(conn.lastSuccessAt ? new Date(conn.lastSuccessAt) : null, new Date());
  return <span className="flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="size-3.5" /> Connected · {f.label}</span>;
}

function DisconnectButton({ provider, purgeLabel }: { provider: string; purgeLabel?: string }) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" size="sm">
          <Unplug /> Disconnect
        </Button>
      }
      title="Disconnect integration"
      description="Stored credentials are deleted. Synchronization stops."
      action={disconnectIntegration}
      submitLabel="Disconnect"
    >
      {() => (
        <>
          <input type="hidden" name="provider" value={provider} />
          {purgeLabel ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="purge" className="mt-0.5 size-4" />
              <span>{purgeLabel}</span>
            </label>
          ) : null}
        </>
      )}
    </FormDialog>
  );
}

function SyncButton({ provider }: { provider: string }) {
  const { syncLms } = useSync();
  const { onSubmit, pending } = useFormAction(syncNow);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap gap-2">
      <input type="hidden" name="provider" value={provider} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        <RefreshCw className={cn(pending && "animate-spin")} /> Sync now
      </Button>
      {/* The extension syncs the LMS from an LMS tab, so open one. */}
      {provider === "lms" ? (
        <Button type="button" variant="outline" size="sm" onClick={syncLms}>
          <ExternalLink /> Sync LMS
        </Button>
      ) : null}
    </form>
  );
}

export function IntegrationCard({
  def,
  connection,
  runs,
  env,
  pushDevices,
  lmsHost,
}: {
  def: ProviderDefinition;
  connection: Conn | null;
  runs: Run[];
  env: { push: boolean };
  pushDevices: number;
  lmsHost: string;
}) {
  const a = AVAIL[def.availability];
  const connected = connection && connection.status !== "DISCONNECTED";

  return (
    <article id={def.id} className="flex scroll-mt-20 flex-col rounded-xl border bg-card p-4 shadow-xs target:ring-2 target:ring-primary">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{def.name}</h3>
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", a.className)}>{a.label}</span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">{def.description}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1">
        {def.capabilities.map((c) => (
          <Badge key={c} variant="outline" className="text-[10px] font-normal">
            {c}
          </Badge>
        ))}
      </div>

      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{def.note}</p>


      <div className="mt-4 border-t pt-3">
        {def.id === "web-push" ? (
          <div className="space-y-2">
            <span className="text-xs text-muted-foreground">{pushDevices} device{pushDevices === 1 ? "" : "s"} registered</span>
            <PushToggle configured={env.push} />
          </div>
        ) : def.id === "claude" ? (
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>
              In Claude: Settings → Connectors → Add custom connector, with the address <code className="select-all text-[11px] text-foreground">https://nustorbit.vercel.app/api/mcp</code>
            </p>
            <p>
              Manage which apps can read your data in <Link href="/settings" className="text-primary hover:underline">Settings</Link>.
            </p>
          </div>
        ) : (
          <>
            <StatusLine conn={connection} />
            {connection?.accountLabel && connected ? <p className="mt-1 text-xs text-muted-foreground">Account: {connection.accountLabel}</p> : null}
            {connection?.lastError ? (
              <p className="mt-1 text-xs text-destructive" role="alert">
                {connection.lastError}
              </p>
            ) : null}
          </>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          {def.id === "lms" ? (
            <>
              <Button asChild size="sm" variant={connected ? "outline" : "default"}>
                <Link href="/integrations/extension">
                  <Puzzle /> Browser extension
                </Link>
              </Button>
              <FormDialog
                trigger={
                  <Button size="sm" variant="ghost">
                    <LogIn /> {connected ? "Reconnect account" : "Connect NUST account"}
                  </Button>
                }
                title="Sign in to NUST LMS"
                description="Only works if the LMS allows Moodle app sign-in. NUST currently doesn't (the LMS signs in through ams.nust.edu.pk with a human check), so use the calendar link instead. When it is allowed, Orbit exchanges your username and password once for an access token and keeps only the token, encrypted."
                action={connectLmsLogin}
                submitLabel="Connect & sync"
              >
                {(s) => (
                  <>
                    <TextField label="LMS username" name="username" required autoComplete="off" autoCapitalize="none" state={s} />
                    <TextField label="LMS password" name="password" type="password" required autoComplete="off" state={s} />
                    <p className="text-xs text-muted-foreground">Your password is sent once to the LMS to get a token and is never stored or logged. Disconnect any time to delete the token. Requires LMS_LEGACY_TLS=1 on the server.</p>
                  </>
                )}
              </FormDialog>
              <FormDialog
                trigger={
                  <Button size="sm" variant="outline">
                    <Link2 /> Calendar link
                  </Button>
                }
                title="Connect NUST LMS calendar"
                description="In the LMS open Calendar → Export calendar, choose “All events” and “Recent and next 60 days”, then click “Get calendar URL”. Paste that link here. It is stored encrypted and only used to read your calendar."
                action={connectLmsFeed}
                submitLabel="Save & sync"
              >
                {(s) => <TextField label="Calendar export URL" name="url" type="url" required placeholder={`https://${lmsHost}/calendar/export_execute.php?…`} state={s} autoComplete="off" />}
              </FormDialog>
              <FormDialog
                trigger={
                  <Button size="sm" variant="ghost">
                    <KeyRound /> Web-service token
                  </Button>
                }
                title="Moodle web-service token (advanced)"
                description="Only if the LMS shows Preferences → Security keys with a “Moodle mobile web service” key. That key lets Orbit read courses, assignments, submission status and grades. Never paste your LMS password."
                action={connectLmsToken}
                submitLabel="Verify & sync"
              >
                {(s) => <TextField label="Token (32 characters)" name="token" required autoComplete="off" state={s} />}
              </FormDialog>
              {connected ? <SyncButton provider="lms" /> : null}
              {connection ? <DisconnectButton provider="lms" purgeLabel="Also delete everything imported from the LMS" /> : null}
            </>
          ) : def.id === "qalam" ? (
            <>
              <FormDialog
                trigger={
                  <Button size="sm" variant={connected ? "outline" : "default"}>
                    <LogIn /> {connected ? "Reconnect account" : "Connect Qalam account"}
                  </Button>
                }
                title="Sign in to Qalam"
                description="Enter the username and password you use on qalam.nust.edu.pk. Orbit signs in like your browser does and reads your courses, attendance, marks (with class averages), timetable and results."
                action={connectQalamLogin}
                submitLabel="Connect & sync"
              >
                {(s) => (
                  <>
                    <TextField label="Qalam username" name="username" required autoComplete="off" autoCapitalize="none" state={s} />
                    <TextField label="Qalam password" name="password" type="password" required autoComplete="off" state={s} />
                    <label className="flex items-start gap-2 text-xs">
                      <input type="checkbox" name="consent" required className="mt-0.5 size-4" />
                      <span>
                        Store my Qalam login encrypted so Orbit can sign in again when Qalam&apos;s session expires. Qalam has no tokens, so this is needed for automatic sync. If this server were ever compromised, the login could be exposed; your NUST
                        password may also unlock the LMS and email. Disconnect any time to delete it.
                      </span>
                    </label>
                  </>
                )}
              </FormDialog>
              {connected ? <SyncButton provider="qalam" /> : null}
              {connection ? <DisconnectButton provider="qalam" purgeLabel="Also delete everything synced from Qalam" /> : null}
            </>
          ) : null}
        </div>
      </div>

      {runs.length ? (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer text-muted-foreground">Sync history</summary>
          <ul className="mt-2 space-y-1">
            {runs.map((r) => (
              <li key={r.id} className="flex gap-2">
                <span className={cn("font-medium", r.status === "FAILED" ? "text-destructive" : r.status === "SUCCESS" ? "text-success" : "text-muted-foreground")}>{r.status}</span>
                <span className="text-muted-foreground">
                  {new Date(r.startedAt).toLocaleString()} · {r.trigger}
                  {r.status !== "FAILED" ? ` · +${r.created} / ~${r.updated}` : ""}
                </span>
                {r.error ? <span className="truncate text-destructive">{r.error}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}
