import { describe, expect, it } from "vitest";
import { parseGpaLock } from "@/lib/gpa-lock";

describe("CGPA lock settings", () => {
  it("accepts only complete settings", () => {
    expect(parseGpaLock(JSON.stringify({ method: "native" }))).toEqual({ method: "native" });
    expect(parseGpaLock(JSON.stringify({ method: "tap", credentialId: "x" }))).toEqual({ method: "tap" });
    expect(parseGpaLock(JSON.stringify({ method: "webauthn", credentialId: "abc_-1" }))).toEqual({ method: "webauthn", credentialId: "abc_-1" });
  });
  it("treats broken or unknown values as no lock", () => {
    expect(parseGpaLock(null)).toBeNull();
    expect(parseGpaLock("not json")).toBeNull();
    expect(parseGpaLock(JSON.stringify({ method: "webauthn" }))).toBeNull();
    expect(parseGpaLock(JSON.stringify({ method: "face-id" }))).toBeNull();
  });
});
