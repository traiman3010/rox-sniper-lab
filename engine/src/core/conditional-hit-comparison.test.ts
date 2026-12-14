import { describe, expect, it } from "vitest";
import {
  compareConditionalHitScore,
  CONDITIONAL_HIT_METRIC_SCOPE,
} from "./conditional-hit-comparison";

describe("conditional critical-hit comparison display", () => {
  it("anchors the current build at index100 and computes signed relative differences", () => {
    expect(compareConditionalHitScore(500_000, 500_000)).toEqual({
      baselineIndex: 100,
      index: 100,
      diffPercent: 0,
      unavailableReason: null,
    });
    const increased = compareConditionalHitScore(600_000, 500_000);
    expect(increased.index).toBeCloseTo(120);
    expect(increased.diffPercent).toBeCloseTo(20);
    const decreased = compareConditionalHitScore(400_000, 500_000);
    expect(decreased.index).toBeCloseTo(80);
    expect(decreased.diffPercent).toBeCloseTo(-20);
    expect(CONDITIONAL_HIT_METRIC_SCOPE).toBe("conditional-critical-hit");
  });
  it("does not create relative values from missing, zero, negative or nonfinite baselines", () => {
    for (const baseline of [null, undefined, 0, -1, NaN, Infinity, -Infinity]) {
      const result = compareConditionalHitScore(500_000, baseline);
      expect(result.baselineIndex).toBeNull();
      expect(result.index).toBeNull();
      expect(result.diffPercent).toBeNull();
      expect(result.unavailableReason).not.toBeNull();
    }
  });
  it("keeps an available baseline separate from an unavailable candidate score", () => {
    for (const score of [null, undefined, NaN, Infinity, -Infinity])
      expect(compareConditionalHitScore(score, 500_000)).toEqual({
        baselineIndex: 100,
        index: null,
        diffPercent: null,
        unavailableReason: "score-unavailable",
      });
    expect(compareConditionalHitScore(0, 500_000)).toEqual({
      baselineIndex: 100,
      index: 0,
      diffPercent: -100,
      unavailableReason: null,
    });
  });
  it("rejects overflow even when both original scores are finite", () => {
    expect(
      compareConditionalHitScore(Number.MAX_VALUE, Number.MIN_VALUE),
    ).toEqual({
      baselineIndex: 100,
      index: null,
      diffPercent: null,
      unavailableReason: "comparison-overflow",
    });
    expect(
      compareConditionalHitScore(Number.MAX_VALUE, Number.MAX_VALUE),
    ).toEqual({
      baselineIndex: 100,
      index: 100,
      diffPercent: 0,
      unavailableReason: null,
    });
  });
});
