"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { nustSignInAction } from "./nust-action";
import { afterSignInPath, twoFactorPath } from "@/lib/next-path";

export function NustSignInForm() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      let r;
      try {
        r = await nustSignInAction(null, fd);
      } catch {
        r = { ok: false as const, error: "Something went wrong. Please try again." };
      }
      if (!r.ok) {
        setError(r.error);
        return;
      }
      if (r.notice) toast.warning(r.notice, { duration: 10_000 });
      if (r.twoFactor) {
        router.replace(twoFactorPath());
        return;
      }
      toast.success("Signed in.");
      router.replace(afterSignInPath());
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="login">NUST email</Label>
        <Input id="login" name="login" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" placeholder="name.bscs23seecs@seecs.edu.pk" required autoFocus />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="password">NUST password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
        <p className="text-xs text-muted-foreground">The one you use for Qalam.</p>
      </div>
      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <input type="checkbox" name="consent" required defaultChecked className="mt-0.5 size-4 accent-[var(--primary)]" />
        <span>
          Keep my NUST login encrypted so Orbit can check Qalam and the LMS in the background for new marks and submission updates. Disconnect Qalam in
          Integrations to delete it.
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" name="remember" defaultChecked className="size-4 accent-[var(--primary)]" /> Keep me signed in on this device
      </label>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="h-9">
        {pending ? <Loader2 className="animate-spin" /> : null} {pending ? "Checking with Qalam…" : "Sign in with NUST"}
      </Button>
    </form>
  );
}
