/**
 * Grade-point scale, semester GPA (SGPA), CGPA and CGPA planning.
 *
 * Orbit never converts percentages into letter grades (NUST grades are often
 * relative). What it can do, once the student confirms a scale, is turn a
 * recorded LETTER into grade points. Every derived value keeps its origin so
 * the UI can label "from your scale" separately from points copied off a
 * transcript.
 */

export type RepeatPolicy = "latest" | "best" | "all";

/**
 * Commonly published NUST undergraduate scale. It is a preset the student must
 * confirm against their own regulations / transcript before it is used.
 * Grades mapped to "-" carry no grade points and are left out of GPA.
 */
export const NUST_UG_PRESET = "A=4.0, B+=3.5, B=3.0, C+=2.5, C=2.0, D+=1.5, D=1.0, F=0, I=-, W=-, X=-";

export type GradeScale = {
  /** Upper-cased letter → points; null means "counts for no GPA" (W, I…). */
  points: Map<string, number | null>;
  maxPoints: number;
};

export type ScaleParse = { ok: true; scale: GradeScale; normalized: string } | { ok: false; errors: string[] };

const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;
const normLetter = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "");

/** Parses "A=4, B+=3.5, W=-" (commas, semicolons or new lines; "=" or ":"). */
export function parseGradeScale(text: string | null | undefined): ScaleParse {
  const errors: string[] = [];
  const points = new Map<string, number | null>();
  const parts = (text ?? "")
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ok: false, errors: ["The scale is empty."] };
  for (const part of parts) {
    const m = /^([^=:]+)[=:]\s*(.+)$/.exec(part);
    if (!m) {
      errors.push(`"${part}" should look like A=4.0`);
      continue;
    }
    const letter = normLetter(m[1]);
    if (!/^[A-Z][A-Z0-9+\-]{0,3}$/.test(letter)) {
      errors.push(`"${m[1].trim()}" is not a valid grade label`);
      continue;
    }
    if (points.has(letter)) {
      errors.push(`${letter} is listed twice`);
      continue;
    }
    const raw = m[2].trim();
    if (raw === "-" || raw === "—") {
      points.set(letter, null);
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 10) {
      errors.push(`${letter} needs points between 0 and 10, or "-" for no grade points`);
      continue;
    }
    points.set(letter, n);
  }
  const numeric = [...points.values()].filter((v): v is number => v != null);
  if (numeric.length === 0) errors.push("At least one grade needs grade points.");
  if (errors.length) return { ok: false, errors };
  const normalized = [...points.entries()].map(([l, p]) => `${l}=${p == null ? "-" : p}`).join(", ");
  return { ok: true, scale: { points, maxPoints: Math.max(...numeric) }, normalized };
}

/** The confirmed scale, or null when the student hasn't set one (or it's invalid). */
export function scaleFromPrefs(text: string | null | undefined): GradeScale | null {
  if (!text) return null;
  const p = parseGradeScale(text);
  return p.ok ? p.scale : null;
}

export type PointsOrigin = "recorded" | "scale" | "no-points" | "unknown";

/**
 * Recorded grade points always win. Otherwise the letter is looked up in the
 * confirmed scale. Nothing is ever derived from a percentage.
 */
export function resolvePoints(
  grade: { letter?: string | null; gradePoints?: number | null },
  scale: GradeScale | null,
): { points: number | null; origin: PointsOrigin } {
  if (typeof grade.gradePoints === "number" && Number.isFinite(grade.gradePoints)) return { points: grade.gradePoints, origin: "recorded" };
  if (scale && grade.letter) {
    const key = normLetter(grade.letter);
    if (scale.points.has(key)) {
      const v = scale.points.get(key) ?? null;
      return v == null ? { points: null, origin: "no-points" } : { points: v, origin: "scale" };
    }
  }
  return { points: null, origin: "unknown" };
}

// ── Terms ──────────────────────────────────────────────

const SEASON_ORDER: Record<string, number> = { spring: 1, summer: 2, fall: 3, autumn: 3, winter: 4 };

/**
 * Sort key for terms such as "Fall 2026", "Spring-27", "2026 Fall", "Semester 3".
 * Unrecognised labels sort after recognised ones, alphabetically.
 */
/** Term label for hypothetical (what-if) grades; always sorts after every real term. */
export const PLANNED_TERM = "Planned";

export function termSortKey(term: string | null | undefined): [number, number, string] {
  const t = (term ?? "").toLowerCase();
  if (t === PLANNED_TERM.toLowerCase()) return [3, 0, t];
  const season = Object.keys(SEASON_ORDER).find((s) => t.includes(s));
  const yearMatch = /(?:^|\D)(\d{4}|\d{2})(?:\D|$)/.exec(t);
  if (season && yearMatch) {
    let y = Number(yearMatch[1]);
    if (y < 100) y += 2000;
    return [0, y * 10 + SEASON_ORDER[season], t];
  }
  const sem = /(?:semester|sem|term)\s*(\d{1,2})/.exec(t);
  if (sem) return [1, Number(sem[1]), t];
  return [2, 0, t];
}

export function compareTerms(a: string | null | undefined, b: string | null | undefined): number {
  const ka = termSortKey(a);
  const kb = termSortKey(b);
  return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2]);
}

// ── GPA ────────────────────────────────────────────────

export type GpaInput = {
  id: string;
  /** Identifies the course across attempts (e.g. course code), for repeat handling. */
  courseKey: string;
  term: string | null;
  creditHours: number | null | undefined;
  letter?: string | null;
  gradePoints?: number | null;
};

export type GpaRow = GpaInput & {
  points: number | null;
  origin: PointsOrigin;
  /** Counted in its own semester GPA. */
  inSgpa: boolean;
  /** Counted in CGPA (false for superseded repeat attempts). */
  inCgpa: boolean;
  supersededBy?: string;
};

export type TermGpa = { term: string; sgpa: number | null; credits: number; qualityPoints: number; rows: GpaRow[] };

export type GpaSummary = {
  terms: TermGpa[];
  cgpa: number | null;
  /** Credit hours counted in CGPA. */
  cgpaCredits: number;
  qualityPoints: number;
  derivedFromScale: number;
  notes: string[];
};

const UNSPECIFIED = "Unspecified term";

export function computeGpa(inputs: GpaInput[], scale: GradeScale | null, repeatPolicy: RepeatPolicy = "latest"): GpaSummary {
  const notes: string[] = [];
  const rows: GpaRow[] = inputs.map((g) => {
    const { points, origin } = resolvePoints(g, scale);
    const hasCredits = typeof g.creditHours === "number" && g.creditHours > 0;
    const counted = points != null && hasCredits;
    return { ...g, points, origin, inSgpa: counted, inCgpa: counted };
  });

  const missingCredits = rows.filter((r) => r.points != null && !(typeof r.creditHours === "number" && r.creditHours > 0)).length;
  if (missingCredits) notes.push(`${missingCredits} grade${missingCredits === 1 ? "" : "s"} left out because the course has no credit hours.`);
  const unknown = rows.filter((r) => r.origin === "unknown").length;
  if (unknown) {
    notes.push(
      scale
        ? `${unknown} grade${unknown === 1 ? " has a letter" : "s have letters"} not in your scale and no recorded points.`
        : `${unknown} grade${unknown === 1 ? "" : "s"} without grade points. Confirm a grade scale in Settings to use letters.`,
    );
  }

  // Repeat handling: among counted attempts of the same course, keep one for CGPA.
  if (repeatPolicy !== "all") {
    const groups = new Map<string, GpaRow[]>();
    for (const r of rows) if (r.inCgpa) groups.set(r.courseKey, [...(groups.get(r.courseKey) ?? []), r]);
    let repeats = 0;
    for (const attempts of groups.values()) {
      if (attempts.length < 2) continue;
      repeats++;
      const ordered = [...attempts].sort((a, b) => compareTerms(a.term, b.term));
      const keep =
        repeatPolicy === "best"
          ? ordered.reduce((best, r) => ((r.points as number) >= (best.points as number) ? r : best))
          : ordered[ordered.length - 1];
      for (const r of attempts) {
        if (r !== keep) {
          r.inCgpa = false;
          r.supersededBy = keep.id;
        }
      }
    }
    if (repeats) notes.push(`${repeats} repeated course${repeats === 1 ? "" : "s"}: CGPA counts only the ${repeatPolicy === "best" ? "best" : "latest"} attempt.`);
  }

  const byTerm = new Map<string, GpaRow[]>();
  for (const r of rows) {
    const t = r.term?.trim() || UNSPECIFIED;
    byTerm.set(t, [...(byTerm.get(t) ?? []), r]);
  }
  const terms: TermGpa[] = [...byTerm.entries()]
    .sort(([a], [b]) => (a === UNSPECIFIED ? 1 : b === UNSPECIFIED ? -1 : compareTerms(a, b)))
    .map(([term, trs]) => {
      let qp = 0;
      let cr = 0;
      for (const r of trs) {
        if (!r.inSgpa) continue;
        qp += (r.points as number) * (r.creditHours as number);
        cr += r.creditHours as number;
      }
      return { term, sgpa: cr > 0 ? round(qp / cr) : null, credits: round(cr), qualityPoints: round(qp), rows: trs };
    });

  let qp = 0;
  let cr = 0;
  for (const r of rows) {
    if (!r.inCgpa) continue;
    qp += (r.points as number) * (r.creditHours as number);
    cr += r.creditHours as number;
  }

  return {
    terms,
    cgpa: cr > 0 ? round(qp / cr) : null,
    cgpaCredits: round(cr),
    qualityPoints: round(qp),
    derivedFromScale: rows.filter((r) => r.origin === "scale").length,
    notes,
  };
}

// ── Planning ───────────────────────────────────────────

export type CgpaPlan =
  | { kind: "invalid"; message: string }
  | { kind: "achieved"; requiredSgpa: number; message: string }
  | { kind: "impossible"; requiredSgpa: number; bestCgpa: number; message: string }
  | { kind: "required"; requiredSgpa: number; message: string };

/**
 * SGPA needed over `nextCredits` new credit hours to reach `targetCgpa`.
 * Assumes no repeats replace earlier grades in that period (stated in the UI).
 */
export function planForCgpa(input: { currentCgpa: number | null; currentCredits: number; targetCgpa: number; nextCredits: number; maxPoints: number }): CgpaPlan {
  const { currentCgpa, currentCredits, targetCgpa, nextCredits, maxPoints } = input;
  if (!(nextCredits > 0)) return { kind: "invalid", message: "Enter the credit hours you will take." };
  if (!(targetCgpa >= 0) || targetCgpa > maxPoints) return { kind: "invalid", message: `Target CGPA must be between 0 and ${maxPoints}.` };
  const base = currentCgpa != null && currentCredits > 0 ? currentCgpa * currentCredits : 0;
  const credits = currentCgpa != null && currentCredits > 0 ? currentCredits : 0;
  const required = round((targetCgpa * (credits + nextCredits) - base) / nextCredits);
  if (required <= 0) {
    return { kind: "achieved", requiredSgpa: 0, message: `Your CGPA stays at or above ${targetCgpa.toFixed(2)} even with the lowest grades. (Failing still has academic consequences.)` };
  }
  if (required > maxPoints) {
    const best = round((base + maxPoints * nextCredits) / (credits + nextCredits));
    return {
      kind: "impossible",
      requiredSgpa: required,
      bestCgpa: best,
      message: `You would need an SGPA of ${required.toFixed(2)}, above the maximum ${maxPoints.toFixed(2)}. A perfect semester reaches a CGPA of ${best.toFixed(2)}.`,
    };
  }
  return { kind: "required", requiredSgpa: required, message: `An SGPA of ${required.toFixed(2)} over ${nextCredits} credit hours brings your CGPA to ${targetCgpa.toFixed(2)}.` };
}

/** Grade options from a scale, highest first, for selects. */
export function scaleOptions(scale: GradeScale): { letter: string; points: number | null }[] {
  return [...scale.points.entries()]
    .map(([letter, points]) => ({ letter, points }))
    .sort((a, b) => (b.points ?? -1) - (a.points ?? -1));
}
