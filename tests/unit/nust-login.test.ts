import { describe, expect, it } from "vitest";
import { looksLikeNustLogin, orbitEmailFor } from "@/server/auth/nust-signin";

describe("NUST login shape", () => {
  it("accepts NUST emails at any school domain, and bare usernames or CMS ids", () => {
    expect(looksLikeNustLogin("SRizwan.bscs23seecs@seecs.edu.pk")).toBe(true);
    expect(looksLikeNustLogin("akhan.bscs26seecs@seecs.edu.pk")).toBe(true);
    expect(looksLikeNustLogin("name@student.nust.edu.pk")).toBe(true);
    expect(looksLikeNustLogin("srizwan.bscs23seecs")).toBe(true);
    expect(looksLikeNustLogin("412345")).toBe(true);
  });
  it("rejects other email providers and junk before Qalam is contacted", () => {
    expect(looksLikeNustLogin("someone@gmail.com")).toBe(false);
    expect(looksLikeNustLogin("srizwan@seecs.edu.pk.evil.example")).toBe(false);
    expect(looksLikeNustLogin("a b")).toBe(false);
    expect(looksLikeNustLogin("x")).toBe(false);
  });
  it("maps logins to Orbit account emails", () => {
    expect(orbitEmailFor(" Name@SEECS.edu.pk ")).toBe("name@seecs.edu.pk");
    expect(orbitEmailFor("412345")).toBe("412345@nust.login.invalid");
  });
});
