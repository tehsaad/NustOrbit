import { describe, expect, it } from "vitest";
import { parseAppRelease, updateAdvice } from "@/domain/app-release";

const SIGNER = "15:97:FA:58:2A:15:A9:4D:65:17:A5:FD:00:0D:C7:65:B8:8B:B1:A1:5C:3A:D6:48:90:51:45:A2:0F:1E:D6:28";
const hex = SIGNER.replace(/:/g, "").toLowerCase();
const release = { versionCode: 12, versionName: "1.0.12", apk: "https://github.com/tehsaad/NustOrbit/releases/download/android-latest/Orbit.apk", signer: SIGNER, signing: "release", builtAt: "2026-12-09T10:00:00Z" };

describe("parseAppRelease", () => {
  it("accepts the Orbit release and normalises the signer", () => {
    expect(parseAppRelease(release)).toEqual({ ...release, signer: hex });
  });
  it("only offers APKs from the Orbit GitHub release", () => {
    expect(parseAppRelease({ ...release, apk: "https://evil.example/Orbit.apk" })).toBeNull();
    expect(parseAppRelease({ ...release, apk: "https://github.com/someone/else/releases/download/x/Orbit.apk" })).toBeNull();
    expect(parseAppRelease({ ...release, versionCode: "abc" })).toBeNull();
    expect(parseAppRelease(null)).toBeNull();
  });
});

describe("updateAdvice", () => {
  const latest = parseAppRelease(release);
  it("offers nothing when the installed build is current", () => {
    expect(updateAdvice({ build: 12, signer: hex }, latest)).toEqual({ kind: "none" });
    expect(updateAdvice({ build: 13, signer: hex }, latest)).toEqual({ kind: "none" });
  });
  it("updates in place when the signing key matches", () => {
    expect(updateAdvice({ build: 11, signer: hex }, latest)).toEqual({ kind: "update", reinstall: false });
  });
  it("warns that a reinstall is needed when the key differs or can't be read (old debug builds)", () => {
    expect(updateAdvice({ build: 3, signer: "ab".repeat(32) }, latest)).toEqual({ kind: "update", reinstall: true });
    expect(updateAdvice({ build: 3, signer: null }, latest)).toEqual({ kind: "update", reinstall: true });
  });
});
