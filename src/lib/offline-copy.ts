/**
 * The copy of the student's last synced data kept on this device for the
 * offline page (public/offline.html reads the same keys). Browser-only.
 */
export const OFFLINE_KEY = "orbit-offline-v1";
/** Set to "1" when the student turned the offline copy off on this device. */
export const OFFLINE_OFF_KEY = "orbit-offline-off";
/** Refresh the copy at most this often while Orbit is open. */
export const OFFLINE_REFRESH_MS = 10 * 60_000;

export type StoredOfflineCopy = { savedAt: string; data: unknown };

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function offlineCopyEnabled(): boolean {
  return storage()?.getItem(OFFLINE_OFF_KEY) !== "1";
}

export function readOfflineCopy(): StoredOfflineCopy | null {
  const raw = storage()?.getItem(OFFLINE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredOfflineCopy;
    return typeof parsed?.savedAt === "string" ? parsed : null;
  } catch {
    return null;
  }
}

/** Whether the saved copy is older than the refresh interval (or missing). */
export function offlineCopyDue(now = Date.now()): boolean {
  const c = readOfflineCopy();
  return !c || now - Date.parse(c.savedAt) > OFFLINE_REFRESH_MS;
}

export function writeOfflineCopy(data: unknown, now = new Date()) {
  try {
    storage()?.setItem(OFFLINE_KEY, JSON.stringify({ savedAt: now.toISOString(), data }));
  } catch {
    /* storage full or blocked: the offline page just has nothing new */
  }
}

/** Removes the saved copy. Called on sign-out, on the sign-in page and when turned off. */
export function clearOfflineCopy() {
  storage()?.removeItem(OFFLINE_KEY);
}

export function setOfflineCopyEnabled(on: boolean) {
  const s = storage();
  if (!s) return;
  if (on) s.removeItem(OFFLINE_OFF_KEY);
  else {
    s.setItem(OFFLINE_OFF_KEY, "1");
    clearOfflineCopy();
  }
}

/** Fetches the latest snapshot and saves it. Quietly does nothing when offline or signed out. */
export async function refreshOfflineCopy(force = false): Promise<boolean> {
  if (!offlineCopyEnabled() || (!force && !offlineCopyDue())) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    const res = await fetch("/api/offline/snapshot", { cache: "no-store", credentials: "same-origin" });
    if (res.status === 401) {
      clearOfflineCopy();
      return false;
    }
    if (!res.ok) return false;
    writeOfflineCopy(await res.json());
    return true;
  } catch {
    return false;
  }
}
