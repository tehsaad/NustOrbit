import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { listExtensionTokens } from "@/server/extension/tokens";
import { unpairExtension } from "@/server/actions/extension";
import { PageHeader } from "@/components/page-header";
import { SectionCard } from "@/components/section-card";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/forms";
import { freshness } from "@/domain/freshness";
import { PairButton } from "./pair-button";

export const metadata: Metadata = { title: "Browser extension" };

const ZIP = "/extension/orbit-lms-sync.zip";

export default async function ExtensionPage() {
  const user = await requireUser();
  const [prefs, tokens, conn] = await Promise.all([
    getPrefs(user.id),
    listExtensionTokens(user.id),
    db.integrationConnection.findUnique({ where: { userId_provider: { userId: user.id, provider: "lms" } }, select: { lastSuccessAt: true, lastError: true, config: true } }),
  ]);
  const day = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: prefs.timezone });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Orbit browser extension"
        description="Keeps your LMS assignments, quizzes, submission status and grades in Orbit, read from the LMS pages you're already signed in to. No LMS password is given to Orbit."
      />

      <SectionCard title="How it works">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          <li>Install the extension in Chrome, Edge, Brave or Firefox on your laptop (steps below).</li>
          <li>Pair it with this Orbit account using the button below.</li>
          <li>
            Sign in to <a className="underline" href="https://lms.nust.edu.pk/my/" target="_blank" rel="noreferrer">lms.nust.edu.pk</a> as usual. While an LMS tab is open, the extension reads your own grades overview, each course&apos;s assignment list and
            grade report, and your calendar export, then sends them to Orbit. It does this at most once an hour, or when you click <span className="font-medium">Sync now</span> in the extension or on your Orbit overview.
          </li>
          <li>Orbit sets reminders for new deadlines and quizzes, and tells you when a submission status or grade changes.</li>
        </ol>
        <p className="mt-3 text-xs text-muted-foreground">
          It never runs without an LMS tab open, never stores your LMS password, reads only pages about you, and waits between page loads so it doesn&apos;t burden the LMS. Phones: Chrome and Safari on iPhone and Chrome on Android can&apos;t run
          extensions, so sync from a laptop (Firefox for Android or Kiwi-style browsers may work but aren&apos;t tested).
        </p>
        {!prefs.dataConsentAt ? (
          <p className="mt-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
            Orbit is waiting for your permission to store your university records. Allow it in <Link className="underline" href="/settings">Settings</Link> first, or syncs will be skipped.
          </p>
        ) : null}
      </SectionCard>

      <SectionCard title="1. Install">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          <li>
            <a className="underline" href={ZIP} download>
              Download the extension
            </a>{" "}
            and unzip it into a folder you&apos;ll keep (the browser loads it from there).
          </li>
          <li>
            <span className="font-medium">Chrome / Edge / Brave:</span> open <code className="text-xs">chrome://extensions</code> (Edge: <code className="text-xs">edge://extensions</code>), turn on Developer mode, click{" "}
            <span className="font-medium">Load unpacked</span> and choose the folder.
          </li>
          <li>
            <span className="font-medium">Firefox:</span> open <code className="text-xs">about:debugging#/runtime/this-firefox</code>, click <span className="font-medium">Load Temporary Add-on</span> and choose{" "}
            <code className="text-xs">manifest.json</code> (Firefox removes it on restart until it is signed).
          </li>
        </ol>
        <Button asChild size="sm" variant="outline" className="mt-3">
          <a href={ZIP} download>
            <Download /> Download the extension (.zip)
          </a>
        </Button>
      </SectionCard>

      <SectionCard title="2. Pair">
        <PairButton />
      </SectionCard>

      <SectionCard title="Paired extensions">
        {conn?.lastSuccessAt ? <p className="mb-2 text-sm text-muted-foreground">LMS {freshness(conn.lastSuccessAt, new Date()).label.toLowerCase()}.</p> : null}
        {conn?.lastError ? <p className="mb-2 text-sm text-destructive">{conn.lastError}</p> : null}
        {tokens.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <ul className="divide-y text-sm">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{t.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    Paired {day(t.createdAt)}
                    {t.lastUsedAt ? `, last sync ${day(t.lastUsedAt)}` : ", hasn't synced yet"}
                  </span>
                </span>
                <ConfirmAction
                  action={unpairExtension}
                  hidden={{ id: t.id }}
                  title="Remove this extension?"
                  description="It stops being able to send LMS data to Orbit right away. Data already synced stays."
                  confirmLabel="Remove"
                  trigger={
                    <Button size="sm" variant="outline">
                      Remove
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
