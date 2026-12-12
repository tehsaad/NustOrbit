import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/server/auth/session";
import { userCount } from "@/server/auth/bootstrap";
import { nustSignInEnabled } from "@/server/auth/nust-signin";
import { SignInForm } from "./sign-in-form";
import { NustSignInForm } from "./nust-sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  if (await getCurrentSession()) redirect("/dashboard");
  const nust = nustSignInEnabled();
  const hasUsers = (await userCount()) > 0;
  return (
    <div className="rounded-2xl border bg-card p-6 shadow-sm">
      {nust ? (
        <>
          <NustSignInForm />
          {hasUsers ? (
            <details className="mt-5 border-t pt-4 text-sm">
              <summary className="cursor-pointer text-muted-foreground">Sign in with an Orbit password instead</summary>
              <div className="mt-4">
                <SignInForm />
              </div>
            </details>
          ) : null}
        </>
      ) : hasUsers ? (
        <SignInForm />
      ) : (
        <div className="text-sm">
          <p className="font-medium">Orbit hasn&apos;t been set up yet.</p>
          <p className="mt-1 text-muted-foreground">
            To sign in with a NUST account, the owner adds their NUST email to <code className="text-xs">ORBIT_NUST_LOGINS</code> in the deployment settings. Or create an
            account from a one-time link with <code className="text-xs">npm run admin:invite</code>.
          </p>
        </div>
      )}
    </div>
  );
}
