import { CloudOff } from "lucide-react";
import { db } from "@/server/db";
import { FreshnessBadge } from "@/components/freshness-badge";

/**
 * When the last Qalam sync failed (Qalam down or slow), say that the marks,
 * attendance and timetable shown are from the last successful sync, and when.
 */
export async function QalamDownNote({ userId }: { userId: string }) {
  const q = await db.integrationConnection.findUnique({ where: { userId_provider: { userId, provider: "qalam" } }, select: { status: true, lastSuccessAt: true, lastSyncAt: true } });
  if (!q || q.status !== "ERROR" || !q.lastSuccessAt) return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/5 p-3 text-sm">
      <CloudOff className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <p className="min-w-0">
        <span className="font-medium">Qalam isn&apos;t responding right now.</span> You&apos;re seeing your data from the last successful sync. <FreshnessBadge lastSuccessAt={q.lastSuccessAt} />
      </p>
    </div>
  );
}
