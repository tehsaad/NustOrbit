/** The release's version.json, validated (only the Orbit GitHub release may be offered as an update). */
export type AppRelease = { versionCode: number; versionName: string; apk: string; signer: string | null; signing: "release" | "debug"; builtAt: string | null };

const APK_URL = /^https:\/\/github\.com\/tehsaad\/NustOrbit\/releases\/download\/[\w.-]+\/Orbit\.apk$/;

export function parseAppRelease(json: unknown): AppRelease | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const code = Number(j.versionCode);
  if (!Number.isInteger(code) || code <= 0 || typeof j.apk !== "string" || !APK_URL.test(j.apk)) return null;
  const signer = typeof j.signer === "string" && /^[0-9a-f:]{40,}$/i.test(j.signer) ? j.signer.replace(/:/g, "").toLowerCase() : null;
  return {
    versionCode: code,
    versionName: typeof j.versionName === "string" ? j.versionName.slice(0, 40) : `1.0.${code}`,
    apk: j.apk,
    signer,
    signing: j.signing === "release" ? "release" : "debug",
    builtAt: typeof j.builtAt === "string" ? j.builtAt.slice(0, 40) : null,
  };
}

export type UpdateAdvice = { kind: "none" } | { kind: "update"; reinstall: boolean };

/**
 * Whether to offer an update, and whether Android will need the old app removed
 * first (it refuses an install signed with a different key).
 */
export function updateAdvice(installed: { build: number; signer: string | null }, latest: AppRelease | null): UpdateAdvice {
  if (!latest || !(latest.versionCode > installed.build)) return { kind: "none" };
  const sameKey = installed.signer != null && latest.signer != null && installed.signer === latest.signer;
  return { kind: "update", reinstall: !sameKey };
}
