/**
 * New course material on the LMS, turned into "What's new" events: one per new file
 * ("Lec-23 (PDF) added"), or one per week section when several items land there
 * together ("New material for 12–19 Jan").
 */

export type MaterialItem = { cmid: string; lmsCourseId: string; name: string; modname: string; section?: string | null; sectionNum?: number | null; fileType?: string | null };

export type MaterialDraft = { kind: "NEW_MATERIAL"; source: "LMS"; courseId: string | null; entityKey: string; title: string; detail: string | null; url: string | null };

/** Activity types that are course material (not submissions, quizzes or forums). */
export const MATERIAL_MODS: ReadonlySet<string> = new Set(["resource", "folder", "url", "page", "book", "label", "lesson", "h5pactivity", "scorm", "imscp", "lti"]);

const KIND_LABEL: Record<string, string> = { folder: "folder", url: "link", page: "page", book: "book", lesson: "lesson", h5pactivity: "activity", scorm: "package", lti: "tool" };

/** "Lec-23" + "pdf" → "Lec-23 (PDF)". */
export function materialLabel(m: Pick<MaterialItem, "name" | "modname" | "fileType">): string {
  const type = m.fileType ? m.fileType.toUpperCase() : KIND_LABEL[m.modname];
  return type ? `${m.name} (${type})` : m.name;
}

/** Events for newly seen material, grouping 3 or more new items in one section. */
export function materialDrafts(
  items: MaterialItem[],
  course: (lmsCourseId: string) => { id: string | null; label: string | null },
  base: string,
  groupAt = 3,
): MaterialDraft[] {
  const out: MaterialDraft[] = [];
  const bySection = new Map<string, MaterialItem[]>();
  for (const m of items) {
    if (m.modname === "label") continue; // text on the page, not a file
    const key = `${m.lmsCourseId}|${m.sectionNum ?? m.section ?? ""}`;
    bySection.set(key, [...(bySection.get(key) ?? []), m]);
  }
  for (const group of bySection.values()) {
    const first = group[0];
    const c = course(first.lmsCourseId);
    const where = [c.label, first.section].filter(Boolean).join(" · ") || null;
    if (group.length >= groupAt && first.section) {
      const names = group.slice(0, 4).map(materialLabel).join(", ");
      out.push({
        kind: "NEW_MATERIAL",
        source: "LMS",
        courseId: c.id,
        entityKey: `LMS:material-section:${first.lmsCourseId}:${first.sectionNum ?? first.section}:${group.map((g) => g.cmid).sort().join(",").slice(0, 120)}`,
        title: `${c.label ? `${c.label}: ` : ""}New material for ${first.section}`,
        detail: `${group.length} items: ${names}${group.length > 4 ? "…" : ""}`,
        url: `${base}/course/view.php?id=${first.lmsCourseId}${first.sectionNum != null ? `#section-${first.sectionNum}` : ""}`,
      });
      continue;
    }
    for (const m of group) {
      out.push({
        kind: "NEW_MATERIAL",
        source: "LMS",
        courseId: c.id,
        entityKey: `LMS:material:${m.cmid}`,
        title: `${c.label ? `${c.label}: ` : ""}${materialLabel(m)} added on the LMS`,
        detail: where,
        url: `${base}/mod/${m.modname}/view.php?id=${m.cmid}`,
      });
    }
  }
  return out;
}
