import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/server/auth/session";
import { getPrefs } from "@/server/prefs";
import { validateAuthorizeRequest, type AuthorizeParams } from "@/server/oauth/core";
import { MCP_PLAN_SCOPE } from "@/server/oauth/config";
import { OrbitMark } from "@/components/shell/orbit-mark";
import { Button } from "@/components/ui/button";
import { decideAuthorization } from "./actions";

export const metadata: Metadata = { title: "Connect to Orbit", robots: { index: false } };
export const dynamic = "force-dynamic";

const FIELDS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "scope", "state", "resource"] as const;

/**
 * OAuth consent screen for the MCP connector. Only a signed-in Orbit user
 * (Sign in with NUST or Orbit password, with two-step verification if on) can
 * approve, and only for themselves.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const params: AuthorizeParams = {};
  for (const f of FIELDS) {
    const v = sp[f];
    if (typeof v === "string" && v) params[f] = v;
  }
  const session = await getCurrentSession();
  if (!session) {
    const qs = new URLSearchParams(params as Record<string, string>).toString();
    redirect(`/sign-in?next=${encodeURIComponent(`/oauth/authorize?${qs}`)}`);
  }
  const check = await validateAuthorizeRequest(params);
  if (!check.ok && "redirect" in check) redirect(check.redirect);
  const prefs = await getPrefs(session.user.id);

  return (
    <div className="sky-panel flex min-h-dvh items-start justify-center px-4 py-14 sm:items-center">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <OrbitMark className="size-10" />
          <span className="font-display-tight text-4xl font-bold">Orbit</span>
        </div>
        <div className="rounded-2xl border bg-card p-6">
          {!check.ok ? (
            <>
              <h1 className="font-display text-xl font-semibold">This connection can&apos;t continue</h1>
              <p className="mt-2 text-sm text-muted-foreground">{check.show}</p>
            </>
          ) : (
            <>
              <h1 className="font-display text-xl font-semibold">Allow {check.value.client.name} to use your Orbit data?</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Signed in as <span className="text-foreground">{session.user.email}</span>.
              </p>
              <div className="mt-4 text-sm">
                <p className="font-semibold">It will be able to read</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                  <li>your courses, timetable and attendance</li>
                  <li>your marks, class averages and GPA</li>
                  <li>your assignments, deadlines and recent updates</li>
                </ul>
                {check.value.scope.includes(MCP_PLAN_SCOPE) ? (
                  <>
                    <p className="mt-3 font-semibold">It will also be able to</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                      <li>add tasks and reminders to your Orbit, and tick off tasks</li>
                    </ul>
                  </>
                ) : null}
                <p className="mt-3 text-muted-foreground">
                  It can&apos;t change your marks, attendance or assignments, can&apos;t change anything in Qalam or the LMS, and never sees your NUST password. Disconnect it any time in Settings, under Connected apps.
                </p>
                {!prefs.dataConsentAt ? (
                  <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
                    Orbit isn&apos;t storing your academic records yet, so there will be nothing to read until you allow it in Orbit.
                  </p>
                ) : null}
              </div>
              <form action={decideAuthorization} className="mt-6 flex justify-end gap-2">
                {FIELDS.map((f) => (params[f] ? <input key={f} type="hidden" name={f} value={params[f]} /> : null))}
                <Button type="submit" name="decision" value="deny" variant="ghost">
                  Deny
                </Button>
                <Button type="submit" name="decision" value="allow">
                  Allow
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
