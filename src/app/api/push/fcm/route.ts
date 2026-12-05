import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { getUserOrNull } from "@/server/auth/session";
import { fcmConfigured } from "@/server/notify/fcm";

/** Registers / removes the Firebase token of the signed-in user's Orbit Android app. */
const schema = z.object({ token: z.string().min(20).max(4096).regex(/^[\w:.\-]+$/), platform: z.enum(["android"]).default("android") });

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return Boolean(origin) && origin === new URL(request.url).origin;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid token" }, { status: 400 });
  await db.deviceToken.upsert({
    where: { token: parsed.data.token },
    create: { userId: user.id, token: parsed.data.token, platform: parsed.data.platform },
    update: { userId: user.id, lastSeenAt: new Date() },
  });
  // The app relies on server pushes only when the server can actually send them.
  return NextResponse.json({ ok: true, delivering: fcmConfigured() });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { token?: string } | null;
  if (body?.token) await db.deviceToken.deleteMany({ where: { token: body.token, userId: user.id } });
  return NextResponse.json({ ok: true });
}
