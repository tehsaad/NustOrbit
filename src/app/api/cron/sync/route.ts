import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { isAuthorizedCron } from "@/server/cron-auth";
import { runSync } from "@/server/integrations/sync";
import { SYNC_HANDLERS } from "@/server/integrations/handlers";
import { extensionOnly } from "@/server/integrations/providers/lms";

export const maxDuration = 300;

// Opening Orbit syncs too (every 15 minutes); this keeps alerts fresh when it's closed.
const MIN_INTERVAL_MS = 55 * 60_000;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const cutoff = new Date(Date.now() - MIN_INTERVAL_MS);
  // NEEDS_REAUTH / DISCONNECTED / PAUSED connections are not polled.
  const due = await db.integrationConnection.findMany({
    where: { provider: { in: Object.keys(SYNC_HANDLERS) }, status: { in: ["CONNECTED", "ERROR"] }, OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: cutoff } }] },
    take: 60,
  });
  const results = [];
  // An LMS connection fed only by the browser extension has nothing for the server to fetch.
  for (const c of due.filter((c) => !extensionOnly(c)).slice(0, 20)) {
    const r = await runSync(c, "cron", SYNC_HANDLERS[c.provider]);
    results.push({ provider: c.provider, status: r.status });
  }
  return NextResponse.json({ ran: results.length, results });
}
