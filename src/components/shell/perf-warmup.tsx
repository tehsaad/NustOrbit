"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { NAV } from "./nav";

/**
 * Once the current page has settled, quietly prefetch the main sections so
 * switching tabs feels instant (kept in the client cache for a few minutes),
 * and register the service worker that caches Orbit's static files.
 */
export function PerfWarmup() {
  const router = useRouter();
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const slow = conn?.saveData || conn?.effectiveType === "2g" || conn?.effectiveType === "slow-2g";
    const hasIdle = typeof window.requestIdleCallback === "function";
    const idle = (cb: () => void): number => (hasIdle ? window.requestIdleCallback(cb, { timeout: 4000 }) : globalThis.setTimeout(cb, 1500) as unknown as number);
    const id = idle(() => {
      if (!slow) for (const item of NAV.filter((n) => n.mobile || n.href === "/marks")) router.prefetch(item.href);
      if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    });
    return () => {
      if (hasIdle) window.cancelIdleCallback(id);
      else globalThis.clearTimeout(id);
    };
  }, [router]);
  return null;
}
