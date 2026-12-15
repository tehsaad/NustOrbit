/**
 * Sections on the NUST LMS. One LMS course often serves several sections, so the
 * same lab can have a submission link per section ("Lab 3 submission link for
 * section D"), sometimes restricted to that section's group. These helpers work
 * out which section an activity is for and which section the student is in.
 */

const LETTER = "[A-H]";

/** Section letters an LMS activity name or restriction mentions, e.g. "Submission link for Section D" → ["D"]. */
export function sectionLetters(text: string | null | undefined): string[] {
  if (!text) return [];
  const t = text.replace(/\s+/g, " ");
  const found = new Set<string>();
  // "section D", "Sec-D", "sections A & B", "Section: A, B and C"
  for (const m of t.matchAll(new RegExp(`\\bsec(?:tion)?s?\\b[\\s:.#-]*((?:${LETTER}\\b(?:\\s*(?:,|&|/|\\+|and|-)\\s*)?)+)`, "gi"))) {
    for (const l of m[1].match(new RegExp(`\\b${LETTER}\\b`, "gi")) ?? []) found.add(l.toUpperCase());
  }
  // "SectionD", "SecE" (no space)
  for (const m of t.matchAll(new RegExp(`\\bsec(?:tion)?(${LETTER})\\b`, "gi"))) found.add(m[1].toUpperCase());
  // "D section", "D-Section"
  for (const m of t.matchAll(new RegExp(`\\b(${LETTER})\\s*-?\\s*sec(?:tion)?\\b`, "gi"))) found.add(m[1].toUpperCase());
  // Programme groups such as "BSCS-14D", "BSCS 2026F-D", "BESE-14 A"
  for (const m of t.matchAll(new RegExp(`\\bB[A-Z]{1,5}\\s*-?\\s*\\d{1,4}[A-Z]?\\s*-?\\s*(${LETTER})\\b`, "g"))) found.add(m[1].toUpperCase());
  return [...found].sort();
}

/** Qalam's class section, e.g. "CS-110-Fall-26-SEECS/BSCS/2026F-D" → { course: "CS110", letter: "D" }. */
export function parseQalamSection(section: string | null | undefined): { course: string | null; letter: string | null } {
  if (!section) return { course: null, letter: null };
  const s = section.trim();
  const code = /^([A-Z]{2,6})\s*-?\s*(\d{2,4}[A-Z]?)\b/i.exec(s);
  const letter = new RegExp(`[-/\\s](${LETTER})\\d?$`, "i").exec(s);
  return { course: code ? `${code[1]}${code[2]}`.toUpperCase() : null, letter: letter ? letter[1].toUpperCase() : null };
}

export const courseKey = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * The student's section for one LMS course: their own setting wins, then Qalam's
 * section for the same course code, then the section most of their Qalam classes share.
 */
export function sectionForCourse(
  lms: { code?: string | null; name?: string | null },
  qalam: { course: string | null; letter: string | null }[],
  override: string | null | undefined,
): string | null {
  if (override && new RegExp(`^${LETTER}$`, "i").test(override.trim())) return override.trim().toUpperCase();
  const hay = `${courseKey(lms.code)} ${courseKey(lms.name)}`;
  const perCourse = qalam.find((q) => q.course && q.letter && hay.includes(q.course));
  if (perCourse) return perCourse.letter;
  const counts = new Map<string, number>();
  for (const q of qalam) if (q.letter) counts.set(q.letter, (counts.get(q.letter) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export type SectionVerdict = { sections: string[]; forMe: boolean; reason?: "restricted" | "other-section" };

/**
 * Whether an activity is for the student. An activity the LMS says is "not available
 * unless you belong to" a group isn't theirs. One named for other sections isn't
 * either, once their section is known. Anything else (no section named) is for everyone.
 */
export function sectionVerdict(a: { title: string; restriction?: string | null; unavailable?: boolean | null }, mySection: string | null): SectionVerdict {
  const sections = [...new Set([...sectionLetters(a.title), ...sectionLetters(a.restriction)])].sort();
  if (a.unavailable && /belong|group/i.test(a.restriction ?? "")) return { sections, forMe: false, reason: "restricted" };
  if (sections.length && mySection && !sections.includes(mySection)) return { sections, forMe: false, reason: "other-section" };
  return { sections, forMe: true };
}
