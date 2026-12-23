"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { BellRing, AlarmClock, Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isNativeApp } from "@/lib/native";
import { parseAppRelease, type AppRelease } from "@/domain/app-release";

/** When the prompt may show again (ms since epoch), set on Not now / Download. */
export const GET_APP_SNOOZE = "orbit.getApp.snoozeUntil";
const DAY = 24 * 60 * 60 * 1000;
const SNOOZE_NOT_NOW = 7 * DAY;
const SNOOZE_DOWNLOADED = 30 * DAY;

/** Android phone browser (not the Orbit app itself, which also says Android). */
export function shouldOfferApk(userAgent: string, native: boolean): boolean {
  return !native && /Android/i.test(userAgent) && /Mobile/i.test(userAgent);
}

/**
 * On an Android phone's browser, offers the Orbit APK once per visit window:
 * a bottom sheet with Download / Not now. Hidden inside the Orbit app, on
 * desktops, tablets and iPhones (which can't install an APK), and when no
 * release is published.
 */
export function GetAppPrompt() {
  const pathname = usePathname();
  const [release, setRelease] = useState<AppRelease | null>(null);
  const [open, setOpen] = useState(false);
  const downloadRef = useRef<HTMLAnchorElement>(null);
  const skip = pathname?.startsWith("/oauth") ?? false;

  useEffect(() => {
    if (skip || !shouldOfferApk(navigator.userAgent, isNativeApp())) return;
    if (Number(localStorage.getItem(GET_APP_SNOOZE) ?? 0) > Date.now()) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/app/latest");
        const latest = parseAppRelease(await res.json().catch(() => null));
        if (cancelled || !latest) return;
        setRelease(latest);
        setOpen(true);
      } catch {
        // Offline: offer it another time.
      }
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [skip]);

  useEffect(() => {
    if (!open) return;
    downloadRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close(SNOOZE_NOT_NOW);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function close(snoozeMs: number) {
    localStorage.setItem(GET_APP_SNOOZE, String(Date.now() + snoozeMs));
    setOpen(false);
  }

  if (!open || !release) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center">
      <button type="button" aria-label="Close" tabIndex={-1} className="absolute inset-0 bg-black/50 backdrop-blur-[2px] animate-in fade-in" onClick={() => close(SNOOZE_NOT_NOW)} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="get-app-title"
        className="relative w-full max-w-md rounded-t-3xl border border-b-0 border-white/10 bg-[#17161f] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-white shadow-2xl animate-in slide-in-from-bottom duration-300"
      >
        <button type="button" aria-label="Not now" className="absolute top-4 right-4 rounded-full p-1 text-white/60 hover:text-white" onClick={() => close(SNOOZE_NOT_NOW)}>
          <X className="size-5" />
        </button>
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" className="size-12 rounded-xl" />
          <div>
            <h2 id="get-app-title" className="font-display text-lg font-semibold leading-tight">
              Get the Orbit app
            </h2>
            <p className="text-sm text-white/60">Android · version {release.versionName}</p>
          </div>
        </div>
        <ul className="mt-4 space-y-2 text-sm text-white/80">
          <li className="flex gap-2">
            <BellRing className="mt-0.5 size-4 shrink-0 text-[#c8f25a]" aria-hidden />
            Phone notifications for deadlines, exams and classes, even when Orbit is closed.
          </li>
          <li className="flex gap-2">
            <AlarmClock className="mt-0.5 size-4 shrink-0 text-[#b9a6ff]" aria-hidden />
            Class alarms in your Clock app, one tap from the timetable.
          </li>
        </ul>
        <p className="mt-3 text-xs text-white/50">After the download, open Orbit.apk and allow your browser to install apps if Android asks.</p>
        <div className="mt-4 flex gap-2">
          <Button asChild size="lg" className="flex-1 bg-[#c8f25a] text-[#0d0c12] hover:bg-[#d6f77e]">
            <a ref={downloadRef} href={release.apk} onClick={() => close(SNOOZE_DOWNLOADED)}>
              <Download /> Download APK
            </a>
          </Button>
          <Button size="lg" variant="ghost" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={() => close(SNOOZE_NOT_NOW)}>
            Not now
          </Button>
        </div>
      </div>
    </div>
  );
}
