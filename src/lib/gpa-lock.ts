/**
 * "Hide my CGPA" on this device, optionally behind the phone's fingerprint or
 * screen lock. public/offline.html reads the same keys.
 *
 * This is a privacy screen for people looking at your phone or laptop, like a
 * banking app's "hide balance". It isn't encryption: the numbers still reach
 * the device. Methods, best first:
 * - "native": the Orbit Android app's BiometricPrompt (OrbitBiometric plugin).
 * - "webauthn": a device-only passkey checked with the platform authenticator
 *   (Touch ID, Windows Hello, Android fingerprint in Chrome). Orbit's server
 *   isn't involved; a successful user-verified assertion is the unlock.
 * - "tap": hidden until tapped, for devices with neither.
 */
import { nativePlugin } from "./native";

export const GPA_LOCK_KEY = "orbit-gpa-lock";
const UNLOCK_KEY = "orbit-gpa-unlocked-until";
export const UNLOCK_MS = 5 * 60_000;
export const GPA_LOCK_EVENT = "orbit-gpa-lock-change";

export type GpaLockMethod = "native" | "webauthn" | "tap";
export type GpaLockSettings = { method: GpaLockMethod; credentialId?: string };

function ls(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
function ss(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function parseGpaLock(raw: string | null | undefined): GpaLockSettings | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<GpaLockSettings>;
    if (v.method === "native" || v.method === "tap") return { method: v.method };
    if (v.method === "webauthn" && typeof v.credentialId === "string" && v.credentialId) return { method: "webauthn", credentialId: v.credentialId };
    return null;
  } catch {
    return null;
  }
}

export function readGpaLock(): GpaLockSettings | null {
  return parseGpaLock(ls()?.getItem(GPA_LOCK_KEY));
}

/** A stable string for useSyncExternalStore. */
export function gpaLockSnapshot(): string {
  const s = readGpaLock();
  if (!s) return "off";
  return isUnlocked() ? `${s.method}:open` : s.method;
}

export function subscribeGpaLock(cb: () => void): () => void {
  window.addEventListener(GPA_LOCK_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(GPA_LOCK_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function changed() {
  window.dispatchEvent(new Event(GPA_LOCK_EVENT));
}

export function isUnlocked(now = Date.now()): boolean {
  const until = Number(ss()?.getItem(UNLOCK_KEY) ?? 0);
  return until > now;
}

export function relock() {
  ss()?.removeItem(UNLOCK_KEY);
  changed();
}

function markUnlocked() {
  ss()?.setItem(UNLOCK_KEY, String(Date.now() + UNLOCK_MS));
  changed();
}

export function disableGpaLock() {
  ls()?.removeItem(GPA_LOCK_KEY);
  ss()?.removeItem(UNLOCK_KEY);
  changed();
}

const b64u = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function nativeAvailable(): Promise<boolean> {
  const p = nativePlugin("OrbitBiometric");
  if (!p?.available) return false;
  try {
    const r = (await p.available()) as { available?: boolean };
    return Boolean(r?.available);
  } catch {
    return false;
  }
}

async function webauthnAvailable(): Promise<boolean> {
  try {
    return typeof window.PublicKeyCredential !== "undefined" && (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** The best lock this device offers. */
export async function bestGpaLockMethod(): Promise<GpaLockMethod> {
  if (await nativeAvailable()) return "native";
  if (await webauthnAvailable()) return "webauthn";
  return "tap";
}

async function nativeVerify(): Promise<boolean> {
  const p = nativePlugin("OrbitBiometric");
  if (!p?.verify) return false;
  try {
    const r = (await p.verify({ title: "Show your CGPA", subtitle: "Use your fingerprint or screen lock" })) as { verified?: boolean };
    return Boolean(r?.verified);
  } catch {
    return false;
  }
}

async function webauthnVerify(credentialId: string): Promise<boolean> {
  try {
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: "public-key", id: fromB64u(credentialId) }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return Boolean(cred);
  } catch {
    return false;
  }
}

/**
 * Turns the lock on with the best method here. For "webauthn" this asks the
 * device to create a local passkey (needs one fingerprint or PIN). Returns the
 * method used, or null if the student cancelled.
 */
export async function enableGpaLock(): Promise<GpaLockMethod | null> {
  const method = await bestGpaLockMethod();
  let settings: GpaLockSettings = { method };
  if (method === "native") {
    if (!(await nativeVerify())) return null;
  } else if (method === "webauthn") {
    try {
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge: random(32),
          rp: { name: "Orbit" },
          user: { id: random(16), name: "Orbit CGPA lock", displayName: "Orbit CGPA lock" },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
          attestation: "none",
          timeout: 60_000,
        },
      })) as PublicKeyCredential | null;
      if (!cred) return null;
      settings = { method, credentialId: b64u(cred.rawId) };
    } catch {
      return null;
    }
  }
  ls()?.setItem(GPA_LOCK_KEY, JSON.stringify(settings));
  ss()?.removeItem(UNLOCK_KEY);
  changed();
  return method;
}

/** Asks for the fingerprint (or a tap) and opens the CGPA for a few minutes. */
export async function unlockGpa(): Promise<boolean> {
  const s = readGpaLock();
  if (!s) return true;
  let ok = false;
  if (s.method === "tap") ok = true;
  else if (s.method === "native") ok = await nativeVerify();
  else if (s.credentialId) ok = await webauthnVerify(s.credentialId);
  if (ok) markUnlocked();
  return ok;
}

export const METHOD_LABEL: Record<GpaLockMethod, string> = {
  native: "your fingerprint or phone screen lock",
  webauthn: "this device's fingerprint, face or PIN",
  tap: "a tap (this device has no fingerprint reader Orbit can use)",
};
