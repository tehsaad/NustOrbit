import { describe, expect, it } from "vitest";
import { materialDrafts, materialLabel } from "@/domain/lms-material";

const course = () => ({ id: "c1", label: "CS-110" });

describe("new LMS material", () => {
  it("names files with their type", () => {
    expect(materialLabel({ name: "Lec-23", modname: "resource", fileType: "pdf" })).toBe("Lec-23 (PDF)");
    expect(materialLabel({ name: "Lab manual", modname: "folder" })).toBe("Lab manual (folder)");
    expect(materialLabel({ name: "Recording", modname: "url" })).toBe("Recording (link)");
  });

  it("makes one event per file, or one per week when several arrive together", () => {
    const one = materialDrafts([{ cmid: "9", lmsCourseId: "812", name: "Lec-23", modname: "resource", fileType: "pptx", section: "12 January - 18 January", sectionNum: 6 }], course, "https://lms.example.edu");
    expect(one).toEqual([
      { kind: "NEW_MATERIAL", source: "LMS", courseId: "c1", entityKey: "LMS:material:9", title: "CS-110: Lec-23 (PPTX) added on the LMS", detail: "CS-110 · 12 January - 18 January", url: "https://lms.example.edu/mod/resource/view.php?id=9" },
    ]);
    const week = materialDrafts(
      ["Lec-24", "Lec-25", "Lab 7 manual"].map((name, i) => ({ cmid: String(20 + i), lmsCourseId: "812", name, modname: "resource", fileType: "pdf", section: "Week 7", sectionNum: 7 })),
      course,
      "https://lms.example.edu",
    );
    expect(week).toHaveLength(1);
    expect(week[0].title).toBe("CS-110: New material for Week 7");
    expect(week[0].detail).toBe("3 items: Lec-24 (PDF), Lec-25 (PDF), Lab 7 manual (PDF)");
    expect(week[0].url).toBe("https://lms.example.edu/course/view.php?id=812#section-7");
  });

  it("skips text labels", () => {
    expect(materialDrafts([{ cmid: "1", lmsCourseId: "812", name: "Welcome", modname: "label" }], course, "x")).toEqual([]);
  });
});
