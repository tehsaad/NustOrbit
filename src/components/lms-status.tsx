import Link from "next/link";
import { PlugZap } from "lucide-react";
import { db } from "@/server/db";

/**
 * Assignments, submissions and deadlines come only from the NUST LMS (Qalam has
 * none). When the LMS isn't connected, say so plainly wherever they'd appear.
 */
export async function LmsStatusBanner({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const lms = await db.integrationConnection.findUnique({ where: { userId_provider: { userId, provider: "lms" } }, select: { status: true, lastError: true } });
  if (lms?.status === "CONNECTED") return null;
  const reason =
    lms?.status === "NEEDS_REAUTH"
      ? "The LMS asked to sign in again, so syncing is paused."
      : lms?.status === "ERROR"
        ? `The last LMS sync failed${lms.lastError ? `: ${lms.lastError}` : "."}`
        : (lms?.lastError ?? "The NUST LMS isn't connected.");
  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/5 p-3 text-sm">
      <PlugZap className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0">
        <p className="font-medium">Assignments and submissions come from the LMS</p>
        {compact ? null : <p className="text-muted-foreground">{reason}</p>}
        <Link href="/integrations#lms" className="mt-1 inline-block text-primary hover:underline">
          {lms?.status === "NEEDS_REAUTH" ? "Reconnect the LMS" : "Connect the LMS"} →
        </Link>
      </div>
    </div>
  );
}
