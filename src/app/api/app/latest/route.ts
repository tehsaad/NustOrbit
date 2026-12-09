import { NextResponse } from "next/server";
import { parseAppRelease } from "@/domain/app-release";

const RELEASE = process.env.ORBIT_ANDROID_RELEASE_URL ?? "https://github.com/tehsaad/NustOrbit/releases/download/android-latest";

/**
 * Latest Orbit Android build (from the release's version.json), for the in-app
 * "Update available" prompt. Public data; cached for 10 minutes.
 */
export async function GET() {
  try {
    const res = await fetch(`${RELEASE}/version.json`, { next: { revalidate: 600 }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return NextResponse.json({ available: false }, { status: 200 });
    const latest = parseAppRelease(await res.json());
    return NextResponse.json(latest ? { available: true, ...latest } : { available: false }, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch {
    return NextResponse.json({ available: false });
  }
}
