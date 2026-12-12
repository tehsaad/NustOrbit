/**
 * Where to go after signing in: the `next` query parameter when it is the
 * connector's authorize page (the only place that sends people to sign in with
 * a return address), otherwise home. Anything else is ignored, so the
 * parameter can't be used to send someone to another site.
 */
export function afterSignInPath(search: string = typeof window === "undefined" ? "" : window.location.search): string {
  const next = new URLSearchParams(search).get("next");
  return next && next.startsWith("/oauth/authorize?") && !next.startsWith("//") ? next : "/dashboard";
}

/** The two-factor step keeps the same return address. */
export function twoFactorPath(search: string = typeof window === "undefined" ? "" : window.location.search): string {
  const next = afterSignInPath(search);
  return next === "/dashboard" ? "/sign-in/two-factor" : `/sign-in/two-factor?next=${encodeURIComponent(next)}`;
}
