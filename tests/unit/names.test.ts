import { describe, expect, it } from "vitest";
import { cleanPersonName, nameFromLogin } from "@/domain/names";
import { accountNameFromPage } from "@/domain/qalam-parse";

describe("student names", () => {
  it("tidies names from university systems", () => {
    expect(cleanPersonName("  SAAD   RIZWAN ")).toBe("Saad Rizwan");
    expect(cleanPersonName("saad rizwan")).toBe("Saad Rizwan");
    expect(cleanPersonName("Saad McRizwan")).toBe("Saad McRizwan");
    expect(cleanPersonName("srizwan.bscs26seecs@seecs.edu.pk")).toBeNull();
    expect(cleanPersonName("123456")).toBeNull();
    expect(cleanPersonName("")).toBeNull();
  });

  it("falls back to the first part of the login, not the whole of it", () => {
    expect(nameFromLogin("srizwan.bscs26seecs@seecs.edu.pk")).toBe("Srizwan");
    expect(nameFromLogin("12345")).toBe("Student");
  });

  it("reads the name from Qalam's account menu", () => {
    expect(accountNameFromPage('<html><body><span class="oe_topbar_name">SAAD RIZWAN</span></body></html>')).toBe("Saad Rizwan");
    expect(accountNameFromPage("<html><body><h1>Dashboard</h1></body></html>")).toBeNull();
  });
});
