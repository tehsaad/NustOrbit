/**
 * Access to the Orbit Android app's native bridge (Capacitor), when the site is
 * running inside it. Everything here is a no-op in a normal browser. No
 * Capacitor npm package is needed: the app injects `window.Capacitor`.
 */
type PluginCall = (opts?: unknown) => Promise<unknown>;
type Plugin = Record<string, PluginCall> & { addListener?: (event: string, cb: (data: unknown) => void) => Promise<{ remove: () => void }> };
type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: Record<string, Plugin | undefined> };

function cap(): CapacitorGlobal | undefined {
  return typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isNativeApp(): boolean {
  return Boolean(cap()?.isNativePlatform?.());
}

export function nativePlugin(name: string): Plugin | undefined {
  return isNativeApp() ? cap()?.Plugins?.[name] : undefined;
}

/** Stable positive 31-bit id for a notification key (Android needs integer ids). */
export function notificationId(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 1) || 1;
}

/** Days for Android's AlarmClock (1 = Sunday … 7 = Saturday) from Orbit's 0 = Sunday … 6 = Saturday. */
export const alarmDay = (dayOfWeek: number) => dayOfWeek + 1;
