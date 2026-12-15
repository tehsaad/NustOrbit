import { describe, expect, it } from "vitest";
import { parseQalamSection, sectionForCourse, sectionLetters, sectionVerdict } from "@/domain/lms-section";

describe("LMS sections", () => {
  it("reads section letters from activity names and restrictions", () => {
    expect(sectionLetters("Submission link for section D")).toEqual(["D"]);
    expect(sectionLetters("Submission Link for Section D")).toEqual(["D"]);
    expect(sectionLetters("Lab 3 (Sec-C)")).toEqual(["C"]);
    expect(sectionLetters("Lab 10 Submission SectionE")).toEqual(["E"]);
    expect(sectionLetters("Lab09 Submission SectionD")).toEqual(["D"]);
    expect(sectionLetters("Sections overview")).toEqual([]);
    expect(sectionLetters("Lab 4 submission - Sections A & B")).toEqual(["A", "B"]);
    expect(sectionLetters("Quiz 2 for sections A, B and C")).toEqual(["A", "B", "C"]);
    expect(sectionLetters("D section lab report")).toEqual(["D"]);
    expect(sectionLetters("Not available unless: You belong to BSCS-14D")).toEqual(["D"]);
    expect(sectionLetters("You belong to BSCS 2026F-A")).toEqual(["A"]);
    expect(sectionLetters("Lab 4")).toEqual([]);
    expect(sectionLetters("Assignment 1 - Second attempt")).toEqual([]);
    expect(sectionLetters("CS-110 Lab A1 report")).toEqual([]);
  });

  it("reads Qalam's section code", () => {
    expect(parseQalamSection("CS-110-Fall-26-SEECS/BSCS/2026F-D")).toEqual({ course: "CS110", letter: "D" });
    expect(parseQalamSection("MATH-101-Fall-26-SEECS/BSCS/2026F-A")).toEqual({ course: "MATH101", letter: "A" });
    expect(parseQalamSection(undefined)).toEqual({ course: null, letter: null });
  });

  it("picks the student's section for a course", () => {
    const qalam = [parseQalamSection("CS-110-Fall-26-SEECS/BSCS/2026F-D"), parseQalamSection("MATH-101-Fall-26-SEECS/BSCS/2026F-A"), parseQalamSection("HU-100-Fall-26-SEECS/BSCS/2026F-D")];
    expect(sectionForCourse({ code: "CS-110", name: "Fundamentals of ICT" }, qalam, null)).toBe("D");
    expect(sectionForCourse({ code: "MATH101 Fall 2026", name: "Calculus" }, qalam, null)).toBe("A");
    expect(sectionForCourse({ code: "PHY-102", name: "Physics" }, qalam, null)).toBe("D");
    expect(sectionForCourse({ code: "CS-110" }, qalam, "b")).toBe("B");
    expect(sectionForCourse({ code: "CS-110" }, [], null)).toBeNull();
  });

  it("keeps only the student's submissions", () => {
    expect(sectionVerdict({ title: "Lab 3 submission link for section D" }, "D").forMe).toBe(true);
    expect(sectionVerdict({ title: "Lab 3 submission link for section C" }, "D")).toEqual({ sections: ["C"], forMe: false, reason: "other-section" });
    expect(sectionVerdict({ title: "Lab 3 for sections C and D" }, "D").forMe).toBe(true);
    expect(sectionVerdict({ title: "Lab 3" }, "D").forMe).toBe(true);
    expect(sectionVerdict({ title: "Lab 3 link for section C" }, null).forMe).toBe(true);
    expect(sectionVerdict({ title: "Lab 3", restriction: "Not available unless: You belong to BSCS-14C", unavailable: true }, null)).toEqual({ sections: ["C"], forMe: false, reason: "restricted" });
  });
});
