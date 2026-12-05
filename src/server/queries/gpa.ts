import "server-only";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { computeGpa, scaleFromPrefs, type GpaInput, type RepeatPolicy } from "@/domain/gpa";

/** Matches attempts of the same course across terms: course code if present, else the course record. */
export function gpaCourseKey(c: { id: string; code: string | null }): string {
  return c.code?.trim().toUpperCase().replace(/\s+/g, "-") || c.id;
}

export function repeatPolicyOf(value: string | null | undefined): RepeatPolicy {
  return value === "best" ? "best" : value === "all" ? "all" : "latest";
}

/** Official grades + SGPA/CGPA, using the student's confirmed scale and repeat policy. */
export async function loadGpa(userId: string) {
  const [prefs, grades] = await Promise.all([
    getPrefs(userId),
    db.grade.findMany({ where: { userId }, include: { course: true }, orderBy: [{ term: "desc" }, { updatedAt: "desc" }] }),
  ]);
  const scale = scaleFromPrefs(prefs.gradeScale);
  const repeatPolicy = repeatPolicyOf(prefs.gradeRepeatPolicy);
  const inputs: GpaInput[] = grades.map((g) => ({
    id: g.id,
    courseKey: gpaCourseKey(g.course),
    term: g.term,
    creditHours: g.course.creditHours,
    letter: g.letter,
    gradePoints: g.gradePoints,
  }));
  return { grades, inputs, scale, repeatPolicy, summary: computeGpa(inputs, scale, repeatPolicy), scaleText: prefs.gradeScale, scaleNote: prefs.gradeScaleNote };
}
