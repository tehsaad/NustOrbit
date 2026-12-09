import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Optimistic redirect only: real authorization happens server-side in
 * requireUser() for every page, action and route handler. Signing in from the
 * connector's authorize page comes back to it (?next=).
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const url = new URL("/sign-in", request.url);
    if (request.nextUrl.pathname === "/oauth/authorize") url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|\\.well-known|_next/static|_next/image|favicon.ico|icon|manifest.webmanifest|sw.js|sign-in|reset-password|forgot-password|claim|privacy|offline).*)",
  ],
};
