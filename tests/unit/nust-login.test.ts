import { describe, expect, it } from "vitest";
import { isAllowedNustLogin, orbitEmailFor } from "@/server/auth/nust-signin";

describe("NUST login allowlist", () => {
  const allowed = ["srizwan.bscs23seecs@seecs.edu.pk"];
  it("matches the full email case-insensitively", () => {
    expect(isAllowedNustLogin("SRizwan.bscs23seecs@seecs.edu.pk", allowed)).toBe(true);
  });
  it("accepts the bare username for an allowlisted email, and vice versa", () => {
    expect(isAllowedNustLogin("srizwan.bscs23seecs", allowed)).toBe(true);
    expect(isAllowedNustLogin("srizwan.bscs23seecs@seecs.edu.pk", ["srizwan.bscs23seecs"])).toBe(true);
  });
  it("rejects anyone else, including same username at another domain", () => {
    expect(isAllowedNustLogin("someone.else@seecs.edu.pk", allowed)).toBe(false);
    expect(isAllowedNustLogin("srizwan.bscs23seecs@evil.example", allowed)).toBe(false);
    expect(isAllowedNustLogin("anyone", [])).toBe(false);
  });
  it("maps logins to Orbit account emails", () => {
    expect(orbitEmailFor(" Name@SEECS.edu.pk ")).toBe("name@seecs.edu.pk");
    expect(orbitEmailFor("412345")).toBe("412345@nust.login.invalid");
  });
});
