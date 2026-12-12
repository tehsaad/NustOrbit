import { NextResponse } from "next/server";
import { getUserOrNull } from "@/server/auth/session";
import { buildOfflineSnapshot } from "@/server/queries/offline-snapshot";

/**
 * The signed-in student's last synced data, for the copy their device keeps for
 * the offline page (session cookie auth). Never cached by the browser or a CDN.
 */
export async function GET() {
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await buildOfflineSnapshot(user.id), { headers: { "Cache-Control": "private, no-store" } });
}
