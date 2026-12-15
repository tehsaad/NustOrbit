"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { syncEverythingNow, syncIfStale, type SyncOutcome } from "@/server/actions/activity";

/** Fired after any sync that may have changed data, so the bell reloads. */
export const ORBIT_SYNCED = "orbit-synced";
/** Asks the Orbit browser extension (pair-content.js) to sync the LMS. */
export const EXTENSION_SYNC_REQUEST = "orbit-extension-sync";
/** The extension answers with this once its LMS sync has been sent to Orbit. */
export const EXTENSION_SYNCED = "orbit-extension-synced";

/** Re-check Qalam and the LMS this often while Orbit stays open and visible. */
const AUTO_EVERY_MS = 15 * 60_000;

/** Where "Sync LMS" sends the student when the extension isn't there to do it. */
export const LMS_URL = "https://lms.nust.edu.pk/my/";

type SyncState = { busy: boolean; manual: boolean; syncNow: () => void; syncLms: () => void; extensionVersion: string | null };

const Ctx = createContext<SyncState>({ busy: false, manual: false, syncNow: () => {}, syncLms: () => {}, extensionVersion: null });
export const useSync = () => useContext(Ctx);

function extensionVersion(): string | null {
  return typeof document === "undefined" ? null : (document.documentElement.dataset.orbitExtension ?? null);
}

/**
 * Keeps Qalam and LMS data fresh without the student doing anything: syncs when
 * Orbit opens, whenever the tab comes back into view, and every 15 minutes while
 * it's open (each only if the last sync is older than 15 minutes). "Sync now"
 * fetches straight away and also asks the browser extension to sync the LMS.
 */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [ext, setExt] = useState<string | null>(extensionVersion);
  const running = useRef(false);

  const finish = useCallback(
    (r: SyncOutcome | null) => {
      if (r && r.synced.length) router.refresh();
      window.dispatchEvent(new Event(ORBIT_SYNCED));
    },
    [router],
  );

  const auto = useCallback(() => {
    if (running.current || document.visibilityState !== "visible") return;
    running.current = true;
    setBusy(true);
    syncIfStale()
      .then((r) => {
        if (r.newUpdates > 0) toast.success(`${r.newUpdates} new update${r.newUpdates > 1 ? "s" : ""} from Qalam/LMS`);
        finish(r);
      })
      .catch(() => finish(null))
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  }, [finish]);

  const syncNow = useCallback(() => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setManual(true);
    const askedExtension = Boolean(extensionVersion());
    if (askedExtension) window.dispatchEvent(new CustomEvent(EXTENSION_SYNC_REQUEST));
    syncEverythingNow()
      .then((r) => {
        const failed = r.results.filter((x) => !x.ok);
        for (const f of failed) toast.error(f.message);
        const parts: string[] = [];
        if (r.synced.length) parts.push(r.newUpdates > 0 ? `${r.newUpdates} new update${r.newUpdates > 1 ? "s" : ""}` : "everything is up to date");
        if (r.lmsViaExtension) parts.push(askedExtension ? "the extension is syncing the LMS" : "open the LMS with the Orbit extension to sync it");
        if (parts.length) toast.success(`Synced: ${parts.join("; ")}.`);
        else if (!failed.length) toast.message("Nothing to sync yet. Connect Qalam or the LMS in Integrations.");
        finish(r);
      })
      .catch(() => {
        toast.error("Sync failed. Check your connection and try again.");
        finish(null);
      })
      .finally(() => {
        running.current = false;
        setBusy(false);
        setManual(false);
      });
  }, [finish]);

  /**
   * "Sync LMS": the extension opens (or shows) an LMS tab and syncs it. Without the
   * extension, the LMS opens in a new tab so the student can sign in there.
   */
  const syncLms = useCallback(() => {
    if (extensionVersion()) {
      window.dispatchEvent(new CustomEvent(EXTENSION_SYNC_REQUEST, { detail: { foreground: true } }));
      toast.message("Opening the LMS: the Orbit extension syncs it there. Keep that tab open for a minute.");
      return;
    }
    window.open(LMS_URL, "_blank", "noopener");
    toast.message("Opened the LMS. To sync it into Orbit automatically, install the Orbit browser extension (Integrations → Browser extension).");
  }, []);

  useEffect(() => {
    auto();
    const onVisible = () => {
      if (document.visibilityState === "visible") auto();
    };
    const onExtension = () => {
      router.refresh();
      window.dispatchEvent(new Event(ORBIT_SYNCED));
    };
    // The extension marks the page once its content script loads, which may be after us.
    const seen = new MutationObserver(() => setExt(extensionVersion()));
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-orbit-extension"] });
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(EXTENSION_SYNCED, onExtension);
    const timer = window.setInterval(auto, AUTO_EVERY_MS);
    return () => {
      seen.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(EXTENSION_SYNCED, onExtension);
      window.clearInterval(timer);
    };
  }, [auto, router]);

  return <Ctx.Provider value={{ busy, manual, syncNow, syncLms, extensionVersion: ext }}>{children}</Ctx.Provider>;
}
