import { NextResponse } from "next/server";
import { getUserOrNull } from "@/server/auth/session";
import { db } from "@/server/db";
import { bellFor } from "@/server/queries/notifications";

const noStore = { "Cache-Control": "private, no-store" };

/** The notification bell's list for the signed-in student (session cookie auth). */
export async function GET() {
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await bellFor(user.id), { headers: noStore });
}

/** Opening the bell marks every update up to now as seen, like "Mark all seen". */
export async function POST() {
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await db.activityEvent.updateMany({ where: { userId: user.id, seenAt: null }, data: { seenAt: new Date() } });
  return NextResponse.json({ ok: true }, { headers: noStore });
}
