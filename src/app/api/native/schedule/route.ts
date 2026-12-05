import { NextResponse } from "next/server";
import { getUserOrNull } from "@/server/auth/session";
import { nativeSchedule } from "@/server/queries/native-schedule";

/** Upcoming notifications for the signed-in user's Android app (session cookie auth). */
export async function GET() {
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ items: await nativeSchedule(user.id) }, { headers: { "Cache-Control": "no-store" } });
}
