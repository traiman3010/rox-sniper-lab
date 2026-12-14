/** Presentation-only comparison of caller-provided critical-hit reference
 * scores. This does not calculate damage or total DPS. */
export const CONDITIONAL_HIT_METRIC_SCOPE = "conditional-critical-hit" as const;

export type ConditionalHitComparisonReason =
  | "baseline-unavailable"
  | "baseline-not-positive"
  | "score-unavailable"
  | "comparison-overflow";

export interface ConditionalHitComparison {
  baselineIndex: 100 | null;
  index: number | null;
  diffPercent: number | null;
  unavailableReason: ConditionalHitComparisonReason | null;
}

export function compareConditionalHitScore(
  score: number | null | undefined,
  baseline: number | null | undefined,
): ConditionalHitComparison {
  if (typeof baseline !== "number" || !Number.isFinite(baseline))
    return {
      baselineIndex: null,
      index: null,
      diffPercent: null,
      unavailableReason: "baseline-unavailable",
    };
  if (baseline <= 0)
    return {
      baselineIndex: null,
      index: null,
      diffPercent: null,
      unavailableReason: "baseline-not-positive",
    };
  if (typeof score !== "number" || !Number.isFinite(score))
    return {
      baselineIndex: 100,
      index: null,
      diffPercent: null,
      unavailableReason: "score-unavailable",
    };
  const ratio = score / baseline;
  const index = ratio * 100;
  const diffPercent = (ratio - 1) * 100;
  if (!Number.isFinite(index) || !Number.isFinite(diffPercent))
    return {
      baselineIndex: 100,
      index: null,
      diffPercent: null,
      unavailableReason: "comparison-overflow",
    };
  return {
    baselineIndex: 100,
    index: index === 0 ? 0 : index,
    diffPercent: diffPercent === 0 ? 0 : diffPercent,
    unavailableReason: null,
  };
}
