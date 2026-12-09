import { NextResponse } from "next/server";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Liveness + database reachability. Reveals no configuration or user data.
 * Server-Timing shows the function region and database round-trip time, to
 * spot a server running far from its database.
 */
export async function GET() {
  let database: "ok" | "error" = "ok";
  const t0 = performance.now();
  let first = 0;
  let second = 0;
  try {
    await db.$queryRaw`SELECT 1`;
    first = performance.now() - t0;
    const t1 = performance.now();
    await db.$queryRaw`SELECT 1`;
    second = performance.now() - t1;
  } catch {
    database = "error";
  }
  const region = (process.env.VERCEL_REGION ?? "local").replace(/[^a-z0-9]/gi, "");
  return NextResponse.json(
    { status: database === "ok" ? "ok" : "degraded", database, time: new Date().toISOString() },
    {
      status: database === "ok" ? 200 : 503,
      headers: { "Cache-Control": "no-store", "Server-Timing": `db-first;dur=${first.toFixed(1)}, db;dur=${second.toFixed(1)}, region;desc="${region}"` },
    },
  );
}
