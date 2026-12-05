import { describe, expect, it } from "vitest";
import { compareTerms, computeGpa, NUST_UG_PRESET, parseGradeScale, planForCgpa, resolvePoints, scaleFromPrefs, scaleOptions } from "@/domain/gpa";

const nust = scaleFromPrefs(NUST_UG_PRESET)!;

describe("parseGradeScale", () => {
  it("parses the NUST preset", () => {
    const p = parseGradeScale(NUST_UG_PRESET);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.scale.points.get("B+")).toBe(3.5);
    expect(p.scale.points.get("W")).toBeNull();
    expect(p.scale.maxPoints).toBe(4);
  });

  it("accepts new lines, colons and lower case", () => {
    const p = parseGradeScale("a: 4\nb+ : 3.5; f=0");
    expect(p.ok).toBe(true);
    if (p.ok) expect(p.normalized).toBe("A=4, B+=3.5, F=0");
  });

  it("reports malformed, duplicate and out-of-range entries", () => {
    const p = parseGradeScale("A=4, A=3, B, C=11");
    expect(p.ok).toBe(false);
    if (p.ok) return;
    expect(p.errors.join(" ")).toMatch(/listed twice/);
    expect(p.errors.join(" ")).toMatch(/should look like/);
    expect(p.errors.join(" ")).toMatch(/between 0 and 10/);
  });

  it("rejects empty and points-free scales", () => {
    expect(parseGradeScale("").ok).toBe(false);
    expect(parseGradeScale("W=-").ok).toBe(false);
    expect(scaleFromPrefs("nonsense")).toBeNull();
  });

  it("lists options highest first", () => {
    expect(scaleOptions(nust)[0]).toEqual({ letter: "A", points: 4 });
  });
});

describe("resolvePoints", () => {
  it("prefers recorded points over the scale", () => {
    expect(resolvePoints({ letter: "A", gradePoints: 3.7 }, nust)).toEqual({ points: 3.7, origin: "recorded" });
  });
  it("derives from letter only with a scale", () => {
    expect(resolvePoints({ letter: " b+ " }, nust)).toEqual({ points: 3.5, origin: "scale" });
    expect(resolvePoints({ letter: "B+" }, null)).toEqual({ points: null, origin: "unknown" });
  });
  it("treats no-point grades separately from unknown letters", () => {
    expect(resolvePoints({ letter: "W" }, nust).origin).toBe("no-points");
    expect(resolvePoints({ letter: "Z" }, nust).origin).toBe("unknown");
  });
});

describe("compareTerms", () => {
  it("orders seasons within and across years", () => {
    const terms = ["Fall 2026", "Spring 2026", "Summer-26", "Spring 2027", "Semester 2", "misc"];
    expect([...terms].sort(compareTerms)).toEqual(["Spring 2026", "Summer-26", "Fall 2026", "Spring 2027", "Semester 2", "misc"]);
  });
});

describe("computeGpa", () => {
  const rows = [
    { id: "1", courseKey: "CS-110", term: "Fall 2025", creditHours: 3, letter: "B" },
    { id: "2", courseKey: "MATH-101", term: "Fall 2025", creditHours: 3, letter: "A" },
    { id: "3", courseKey: "HU-100", term: "Fall 2025", creditHours: 2, letter: "W" },
    { id: "4", courseKey: "PHY-102", term: "Spring 2026", creditHours: 4, letter: "C+" },
    { id: "5", courseKey: "CS-110", term: "Spring 2026", creditHours: 3, letter: "A" },
  ];

  it("computes SGPA per term in chronological order", () => {
    const s = computeGpa(rows, nust);
    expect(s.terms.map((t) => t.term)).toEqual(["Fall 2025", "Spring 2026"]);
    // (3×3 + 4×3) / 6 = 3.5 — W excluded
    expect(s.terms[0].sgpa).toBe(3.5);
    expect(s.terms[0].credits).toBe(6);
    // (2.5×4 + 4×3) / 7 = 3.142857
    expect(s.terms[1].sgpa).toBe(3.14);
    expect(s.derivedFromScale).toBe(4);
  });

  it("counts only the latest attempt of a repeated course in CGPA", () => {
    const s = computeGpa(rows, nust, "latest");
    // MATH 12 + PHY 10 + CS(latest) 12 = 34 / 10
    expect(s.cgpa).toBe(3.4);
    expect(s.cgpaCredits).toBe(10);
    const old = s.terms[0].rows.find((r) => r.id === "1")!;
    expect(old.inCgpa).toBe(false);
    expect(old.inSgpa).toBe(true);
    expect(old.supersededBy).toBe("5");
    expect(s.notes.join(" ")).toMatch(/latest attempt/);
  });

  it("supports best-attempt and count-all policies", () => {
    const worseRepeat = rows.map((r) => (r.id === "5" ? { ...r, letter: "C" } : r));
    expect(computeGpa(worseRepeat, nust, "latest").cgpa).toBe(2.8); // 12+10+6 = 28/10
    expect(computeGpa(worseRepeat, nust, "best").cgpa).toBe(3.1); // 12+10+9 = 31/10
    expect(computeGpa(worseRepeat, nust, "all").cgpaCredits).toBe(13);
  });

  it("explains grades it cannot count", () => {
    const s = computeGpa([{ id: "x", courseKey: "a", term: null, creditHours: null, gradePoints: 3 }, { id: "y", courseKey: "b", term: null, creditHours: 3, letter: "B" }], null);
    expect(s.cgpa).toBeNull();
    expect(s.notes.join(" ")).toMatch(/no credit hours/);
    expect(s.notes.join(" ")).toMatch(/Confirm a grade scale/);
    expect(s.terms[0].term).toBe("Unspecified term");
  });
});

describe("planForCgpa", () => {
  const base = { currentCgpa: 3.2, currentCredits: 60, maxPoints: 4 };
  it("computes the SGPA needed", () => {
    const p = planForCgpa({ ...base, targetCgpa: 3.3, nextCredits: 18 });
    expect(p.kind).toBe("required");
    // (3.3×78 − 192) / 18 = 3.6333
    if (p.kind === "required") expect(p.requiredSgpa).toBe(3.63);
  });
  it("detects impossible targets and reports the best reachable CGPA", () => {
    const p = planForCgpa({ ...base, targetCgpa: 3.6, nextCredits: 18 });
    expect(p.kind).toBe("impossible");
    if (p.kind === "impossible") expect(p.bestCgpa).toBe(3.38);
  });
  it("handles achieved targets, first semesters and bad input", () => {
    expect(planForCgpa({ ...base, targetCgpa: 2.0, nextCredits: 3 }).kind).toBe("achieved");
    expect(planForCgpa({ currentCgpa: null, currentCredits: 0, maxPoints: 4, targetCgpa: 3.5, nextCredits: 17 })).toMatchObject({ kind: "required", requiredSgpa: 3.5 });
    expect(planForCgpa({ ...base, targetCgpa: 5, nextCredits: 3 }).kind).toBe("invalid");
    expect(planForCgpa({ ...base, targetCgpa: 3, nextCredits: 0 }).kind).toBe("invalid");
  });
});

describe("planned term", () => {
  it("sorts after every real or unrecognised term", async () => {
    const { PLANNED_TERM } = await import("@/domain/gpa");
    expect(["misc", PLANNED_TERM, "Fall 2030", "Semester 8"].sort(compareTerms).at(-1)).toBe(PLANNED_TERM);
  });
});
