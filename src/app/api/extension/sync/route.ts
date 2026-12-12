import { NextResponse } from "next/server";
import { authenticateExtension } from "@/server/extension/tokens";
import { syncFromExtension } from "@/server/extension/sync";

export const maxDuration = 60;

const MAX_BODY_BYTES = 3_000_000;
const noStore = { "Cache-Control": "no-store" };

/** The Orbit browser extension posts the student's own LMS data here (Bearer orbx_… token). */
export async function POST(request: Request) {
  const auth = await authenticateExtension(request);
  if (!auth) return NextResponse.json({ error: "This extension isn't paired with Orbit any more. Pair it again from Orbit → Integrations → Browser extension." }, { status: 401, headers: noStore });
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Too much data in one sync." }, { status: 413, headers: noStore });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400, headers: noStore });
  }
  const r = await syncFromExtension(auth.userId, body);
  if (!r.ok) {
    const headers: Record<string, string> = { ...noStore };
    if (r.retryAfter) headers["Retry-After"] = String(r.retryAfter);
    return NextResponse.json({ error: r.error }, { status: r.httpStatus, headers });
  }
  return NextResponse.json(r, { headers: noStore });
}
