import { NextResponse } from "next/server";
import { authenticateExtension } from "@/server/extension/tokens";
import { extensionStatus } from "@/server/extension/sync";

/** Lets the extension popup show whose Orbit account it is paired with and when the LMS last synced. */
export async function GET(request: Request) {
  const auth = await authenticateExtension(request);
  if (!auth) return NextResponse.json({ error: "not_paired" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(await extensionStatus(auth.userId), { headers: { "Cache-Control": "no-store" } });
}
