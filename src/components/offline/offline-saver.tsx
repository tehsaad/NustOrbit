"use client";

import { useEffect } from "react";
import { refreshOfflineCopy } from "@/lib/offline-copy";

/**
 * Keeps this device's offline copy of the last synced data up to date while
 * Orbit is open: shortly after load, when the tab comes back into view and
 * when the connection returns (at most every 10 minutes).
 */
export function OfflineSaver() {
  useEffect(() => {
    const t = globalThis.setTimeout(() => void refreshOfflineCopy(), 2500);
    const onVisible = () => document.visibilityState === "visible" && void refreshOfflineCopy();
    const onOnline = () => void refreshOfflineCopy();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      globalThis.clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, []);
  return null;
}
