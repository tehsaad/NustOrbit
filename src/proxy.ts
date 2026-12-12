import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Optimistic redirect only: real authorization happens server-side in
 * requireUser() for every page, action and route handler. Signing in from the
 * connector's authorize page comes back to it (?next=).
 */
export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  // "/" is the public landing page. Signed-in students (installed app, Android
  // shell) go straight to their dashboard; "/?landing" shows the page anyway.
  if (pathname === "/") {
    if (getSessionCookie(request) && !searchParams.has("landing")) return NextResponse.redirect(new URL("/dashboard", request.url));
    return NextResponse.next();
  }
  if (!getSessionCookie(request)) {
    const url = new URL("/sign-in", request.url);
    if (pathname === "/oauth/authorize") url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|\\.well-known|_next/static|_next/image|favicon.ico|icon|manifest.webmanifest|sw.js|sign-in|reset-password|forgot-password|claim|privacy|offline).*)",
  ],
};
