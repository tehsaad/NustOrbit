"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isNativeApp, nativePlugin } from "@/lib/native";
import { parseAppRelease, updateAdvice, type AppRelease } from "@/domain/app-release";

const DISMISSED = "orbit.native.updateDismissed";

/**
 * Inside the Android app: when a newer APK is published, offers it. Tapping
 * Update hands the download to the phone's browser; Android then installs it
 * over the current app (same signing key) keeping the sign-in and settings.
 */
export function AppUpdateBanner() {
  const [offer, setOffer] = useState<{ latest: AppRelease; reinstall: boolean } | null>(null);

  useEffect(() => {
    if (!isNativeApp()) return;
    let cancelled = false;
    (async () => {
      try {
        const info = (await nativePlugin("App")?.getInfo()) as { build?: string } | undefined;
        const build = Number(info?.build ?? 0);
        let signer: string | null = null;
        try {
          signer = ((await nativePlugin("OrbitDevice")?.appSignature()) as { sha256?: string } | undefined)?.sha256?.toLowerCase() ?? null;
        } catch {
          signer = null; // older app builds can't report their signature
        }
        const res = await fetch("/api/app/latest", { cache: "no-store" });
        const latest = parseAppRelease(await res.json().catch(() => null));
        const advice = updateAdvice({ build, signer }, latest);
        if (cancelled || advice.kind === "none" || !latest) return;
        if (localStorage.getItem(DISMISSED) === String(latest.versionCode)) return;
        setOffer({ latest, reinstall: advice.reinstall });
      } catch {
        // Offline or no release: try again next time.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!offer) return null;
  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3 text-sm">
      <Download className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">Orbit app update available (build {offer.latest.versionCode})</p>
        <p className="text-muted-foreground">
          {offer.reinstall
            ? "This one changes how the app is signed, so Android needs the old app removed first (one time only): uninstall Orbit, then install the download. Future updates install over the top."
            : "Tap Update, open the download and choose Update. Your sign-in and settings stay."}
        </p>
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={() => (window.location.href = offer.latest.apk)}>
            <Download /> Update
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              localStorage.setItem(DISMISSED, String(offer.latest.versionCode));
              setOffer(null);
            }}
          >
            Later
          </Button>
        </div>
      </div>
      <button type="button" aria-label="Dismiss" className="text-muted-foreground" onClick={() => setOffer(null)}>
        <X className="size-4" />
      </button>
    </div>
  );
}
