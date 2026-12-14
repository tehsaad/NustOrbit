/**
 * Marks arithmetic. Terminology (kept distinct in the UI):
 * - raw percentage: Σ obtained / Σ max across graded items, ignoring weights.
 * - weighted contribution: obtained/max × weight, in percentage points of the course.
 * - weighted course percentage so far: contribution / graded weight × 100.
 * Course letter grades are never derived from percentages. Semester GPA and
 * CGPA live in ./gpa.ts, which uses only recorded points or a scale the
 * student confirmed.
 */
export type MarkItem = {
  id?: string;
  title?: string;
  obtainedMarks: number | null | undefined;
  maxMarks: number;
  weightPct: number | null | undefined;
  classAverage?: number | null;
};

export type CourseStanding = {
  gradedCount: number;
  pendingCount: number;
  rawObtained: number;
  rawMax: number;
  /** null when nothing graded yet */
  rawPct: number | null;
  /** True when every item (graded and pending) has a weight. */
  weightsComplete: boolean;
  totalWeight: number;
  gradedWeight: number;
  /** Earned percentage points of the final course total. */
  earnedPoints: number;
  /** Weight of pending items (course points still available). */
  remainingWeight: number;
  /** earned / graded weight × 100 — null if no weighted item is graded. */
  weightedPctSoFar: number | null;
  /** Highest final course % still attainable (earned + all remaining). Null if weights incomplete. */
  maxAttainablePct: number | null;
  warnings: string[];
};

const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;

export function isGraded(item: MarkItem): item is MarkItem & { obtainedMarks: number } {
  return typeof item.obtainedMarks === "number" && Number.isFinite(item.obtainedMarks);
}

export function computeStanding(items: MarkItem[]): CourseStanding {
  const warnings: string[] = [];
  let rawObtained = 0;
  let rawMax = 0;
  let gradedWeight = 0;
  let earnedPoints = 0;
  let remainingWeight = 0;
  let totalWeight = 0;
  let gradedCount = 0;
  let weightsComplete = items.length > 0;

  for (const item of items) {
    if (!(item.maxMarks > 0)) {
      warnings.push(`"${item.title ?? "Untitled"}" has no valid maximum marks and was skipped.`);
      continue;
    }
    const hasWeight = typeof item.weightPct === "number" && item.weightPct >= 0;
    if (!hasWeight) weightsComplete = false;
    else totalWeight += item.weightPct as number;

    if (isGraded(item)) {
      gradedCount++;
      if (item.obtainedMarks > item.maxMarks) warnings.push(`"${item.title ?? "Untitled"}" has obtained marks above the maximum.`);
      rawObtained += item.obtainedMarks;
      rawMax += item.maxMarks;
      if (hasWeight) {
        gradedWeight += item.weightPct as number;
        earnedPoints += (item.obtainedMarks / item.maxMarks) * (item.weightPct as number);
      }
    } else if (hasWeight) {
      remainingWeight += item.weightPct as number;
    }
  }

  if (totalWeight > 100.0001) warnings.push(`Weights add up to ${round(totalWeight)}%, which is more than 100%.`);
  if (weightsComplete && totalWeight < 99.9999 && items.length > 0) {
    warnings.push(`Weights add up to ${round(totalWeight)}%. Add the remaining components to plan accurately.`);
  }

  return {
    gradedCount,
    pendingCount: items.length - gradedCount,
    rawObtained: round(rawObtained),
    rawMax: round(rawMax),
    rawPct: rawMax > 0 ? round((rawObtained / rawMax) * 100) : null,
    weightsComplete,
    totalWeight: round(totalWeight),
    gradedWeight: round(gradedWeight),
    earnedPoints: round(earnedPoints),
    remainingWeight: round(remainingWeight),
    weightedPctSoFar: gradedWeight > 0 ? round((earnedPoints / gradedWeight) * 100) : null,
    maxAttainablePct: weightsComplete ? round(earnedPoints + remainingWeight) : null,
    warnings,
  };
}

export type TargetPlan =
  | { kind: "weights-incomplete"; message: string }
  | { kind: "achieved"; earnedPoints: number; target: number; message: string }
  | { kind: "no-remaining"; earnedPoints: number; target: number; gapPoints: number; message: string }
  | { kind: "impossible"; requiredPctOnRemaining: number; maxAttainablePct: number; gapPoints: number; message: string }
  | { kind: "required"; requiredPctOnRemaining: number; requiredPoints: number; remainingWeight: number; message: string };

/**
 * Average percentage needed across all remaining weighted work to finish at
 * `targetPct` of the course total. Assumes the course total is exactly the sum
 * of the listed weights (must be 100%) and that remaining items are scored
 * uniformly — both stated to the user.
 */
export function planForTarget(standing: CourseStanding, targetPct: number): TargetPlan {
  if (!standing.weightsComplete || Math.abs(standing.totalWeight - 100) > 0.01) {
    return {
      kind: "weights-incomplete",
      message: "A target plan needs every assessment's weight, totalling 100%. Add the missing weights first.",
    };
  }
  const earned = standing.earnedPoints;
  const remaining = standing.remainingWeight;
  const neededPoints = targetPct - earned;
  if (neededPoints <= 0) {
    return { kind: "achieved", earnedPoints: earned, target: targetPct, message: `You have already secured ${earned} of the ${targetPct} points needed.` };
  }
  if (remaining <= 0) {
    return {
      kind: "no-remaining",
      earnedPoints: earned,
      target: targetPct,
      gapPoints: round(neededPoints),
      message: `All weighted work is graded. You finished ${round(neededPoints)} percentage points below the target.`,
    };
  }
  const required = round((neededPoints / remaining) * 100);
  if (required > 100) {
    const maxAttainable = round(earned + remaining);
    return {
      kind: "impossible",
      requiredPctOnRemaining: required,
      maxAttainablePct: maxAttainable,
      gapPoints: round(targetPct - maxAttainable),
      message: `Even full marks on the remaining ${remaining}% would reach ${maxAttainable}%, ${round(targetPct - maxAttainable)} points short.`,
    };
  }
  return {
    kind: "required",
    requiredPctOnRemaining: required,
    requiredPoints: round(neededPoints),
    remainingWeight: remaining,
    message: `Average ${required}% across the remaining ${remaining}% of weighted work to reach ${targetPct}%.`,
  };
}

/** Student % minus class average %, in percentage points (null if either is unknown). */
export function gapToClassAverage(item: MarkItem): number | null {
  if (!isGraded(item) || item.classAverage == null || !(item.maxMarks > 0)) return null;
  return round(((item.obtainedMarks - item.classAverage) / item.maxMarks) * 100);
}

/**
 * Credit-weighted mean of grade points. Only call with grade points that came
 * from an authoritative source; Orbit never converts percentages to points.
 */
export function creditWeightedGpa(rows: { gradePoints: number | null | undefined; creditHours: number | null | undefined }[]): number | null {
  let pts = 0;
  let credits = 0;
  for (const r of rows) {
    if (typeof r.gradePoints !== "number" || typeof r.creditHours !== "number" || r.creditHours <= 0) continue;
    pts += r.gradePoints * r.creditHours;
    credits += r.creditHours;
  }
  return credits > 0 ? round(pts / credits, 2) : null;
}

export type ClassComparison = { classPct: number; youPct: number; count: number };

/**
 * The class average for a course, from the averages Qalam publishes per
 * assessment, next to the student's own percentage on the same assessments
 * (weighted when every one of them has a weight, otherwise raw). Null when no
 * graded assessment has a class average.
 */
export function classComparison(items: MarkItem[]): ClassComparison | null {
  const same = items.filter((i) => isGraded(i) && typeof i.classAverage === "number" && Number.isFinite(i.classAverage) && i.maxMarks > 0);
  if (same.length === 0) return null;
  const you = computeStanding(same);
  const cls = computeStanding(same.map((i) => ({ ...i, obtainedMarks: i.classAverage })));
  const youPct = you.weightedPctSoFar ?? you.rawPct;
  const classPct = cls.weightedPctSoFar ?? cls.rawPct;
  if (youPct == null || classPct == null) return null;
  return { classPct, youPct, count: same.length };
}

// ── Qalam gradebook categories ─────────────────────────

export type CategoryItem = MarkItem & { categoryName?: string | null; categoryWeightPct?: number | null; categoryShownPct?: number | null };

export type CategoryRow = {
  name: string;
  /** Weight of the course as Qalam shows it ("Quizzes 10%"). */
  weightPct: number | null;
  /**
   * Qalam's own figure for the category (its last column). On real Qalam pages
   * this is a percentage of the category with unmarked items counted as 0, not
   * course points, so it is shown as given and never added up.
   */
  shownPct: number | null;
  graded: number;
  total: number;
  /** Your raw percentage on the graded items of this category. */
  youPct: number | null;
  /** Class average as a percentage, on the same graded items that have one. */
  classPct: number | null;
  /** The part of the category's weight already graded: weight × graded items / all items. */
  gradedWeight: number;
};

export type CategoryBreakdown = {
  rows: CategoryRow[];
  /** Σ of Qalam's category totals, only when they read as course points (≤ the graded weight). */
  qalamPoints: number | null;
  /** Σ weight of categories that have at least one graded item. */
  gradedWeight: number;
  /** Σ of every category weight Qalam lists. */
  totalWeight: number;
  /**
   * Course weight already graded, splitting each category's weight evenly over
   * its items (4 of 6 quizzes in a 10% category = 6.67%).
   */
  gradedShare: number;
  /** Course points you have earned on that graded share (of the 100-point course). */
  earnedPoints: number;
  /** The class average's points on the same graded share; null if a graded category has no class average. */
  classPoints: number | null;
  /** Course weight not graded yet: listed weight minus the graded share. */
  remainingWeight: number;
  /** earnedPoints / gradedShare × 100, always 0–100. Null when nothing weighted is graded. */
  estimatedPct: number | null;
  /** classPoints / gradedShare × 100: the class average on the same graded work. */
  classEstimatedPct: number | null;
};

/**
 * Groups a course's assessments by their Qalam category. Category weights are
 * copied from Qalam; percentages are plain averages of marks actually given;
 * course points split each category's weight evenly across its items.
 */
export function categoryBreakdown(items: CategoryItem[]): CategoryBreakdown | null {
  const groups = new Map<string, CategoryItem[]>();
  for (const i of items) {
    if (!i.categoryName) continue;
    const list = groups.get(i.categoryName) ?? [];
    list.push(i);
    groups.set(i.categoryName, list);
  }
  if (groups.size === 0) return null;
  const rows: CategoryRow[] = [];
  let qalamPoints = 0;
  let anyShown = false;
  let gradedWeight = 0;
  let totalWeight = 0;
  let gradedShare = 0;
  let earned = 0;
  let classPts = 0;
  let classKnown = true;
  for (const [name, list] of groups) {
    const weightPct = list.find((i) => i.categoryWeightPct != null)?.categoryWeightPct ?? null;
    const shownPct = list.find((i) => i.categoryShownPct != null)?.categoryShownPct ?? null;
    const valid = list.filter((i) => i.maxMarks > 0);
    const graded = valid.filter((i) => isGraded(i));
    const you = graded.length ? graded.reduce((s, i) => s + (i.obtainedMarks as number), 0) / graded.reduce((s, i) => s + i.maxMarks, 0) : null;
    const withAvg = graded.filter((i) => typeof i.classAverage === "number");
    const cls = withAvg.length ? withAvg.reduce((s, i) => s + (i.classAverage as number), 0) / withAvg.reduce((s, i) => s + i.maxMarks, 0) : null;
    let share = 0;
    if (weightPct != null) {
      totalWeight += weightPct;
      if (graded.length) gradedWeight += weightPct;
      if (graded.length && valid.length) {
        share = (weightPct * graded.length) / valid.length;
        gradedShare += share;
        earned += (you as number) * share;
        if (cls != null) classPts += cls * share;
        else classKnown = false;
      }
    }
    if (shownPct != null && graded.length) {
      qalamPoints += shownPct;
      anyShown = true;
    }
    rows.push({ name, weightPct, shownPct, graded: graded.length, total: list.length, youPct: you != null ? round(you * 100) : null, classPct: cls != null ? round(cls * 100) : null, gradedWeight: round(share) });
  }
  // Qalam's last column is usually a percentage of the category, not course
  // points, so a total above the graded weight is not used as points.
  const pointsUsable = anyShown && qalamPoints <= gradedWeight + 0.5;
  const hasShare = gradedShare > 0;
  return {
    rows,
    qalamPoints: pointsUsable ? round(qalamPoints) : null,
    gradedWeight: round(gradedWeight),
    totalWeight: round(totalWeight),
    gradedShare: round(gradedShare),
    earnedPoints: round(earned),
    classPoints: hasShare && classKnown ? round(classPts) : null,
    remainingWeight: round(Math.max(0, totalWeight - gradedShare)),
    estimatedPct: hasShare ? round(Math.min(100, (earned / gradedShare) * 100)) : null,
    classEstimatedPct: hasShare && classKnown ? round(Math.min(100, (classPts / gradedShare) * 100)) : null,
  };
}

/**
 * A course standing built from Qalam's category weights, for courses whose
 * items carry no weights of their own. Lets the target planner work on them.
 */
export function standingFromCategories(base: CourseStanding, cats: CategoryBreakdown | null): CourseStanding {
  if (base.gradedWeight > 0 || !cats || cats.totalWeight <= 0) return base;
  const complete = Math.abs(cats.totalWeight - 100) <= 0.01;
  return {
    ...base,
    weightsComplete: complete,
    totalWeight: cats.totalWeight,
    gradedWeight: cats.gradedShare,
    earnedPoints: cats.earnedPoints,
    remainingWeight: cats.remainingWeight,
    weightedPctSoFar: cats.estimatedPct,
    maxAttainablePct: complete ? round(cats.earnedPoints + cats.remainingWeight) : null,
  };
}

/**
 * The one "how am I doing so far" percentage for a course: the weighted
 * percentage when items carry weights, else the one from Qalam's category weights.
 */
export function currentCoursePct(standing: Pick<CourseStanding, "weightedPctSoFar">, cats: CategoryBreakdown | null): number | null {
  return standing.weightedPctSoFar ?? cats?.estimatedPct ?? null;
}
