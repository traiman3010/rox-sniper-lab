import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  referenceRoundDown,
  referenceEnchantTotals,
  projectReferenceInt,
  MissingIntMultiplierError,
} from "./workbench-stat-reference";

describe("workbook primary-stat and Enchant arithmetic", () => {
  it("matches the saved sheet INT row using its own source inputs", () => {
    const source = JSON.parse(
      readFileSync("research/arang-raw-20261017/cells.json", "utf8"),
    );
    const cells = source.sheets.find(
      (s: { name: string }) => s.name === "InputTally",
    ).cells;
    expect(cells.P78.formula).toContain(
      "ROUNDDOWN(G78*(1+EnchantAwakening),0)",
    );
    expect(cells.Q78.formula).toBe("=ROUNDDOWN(ROUNDDOWN($P78*(1+$P79),0),0)");
    expect(referenceRoundDown(cells.P78.cached * (1 + cells.P79.cached))).toBe(
      cells.Q78.cached,
    );
    expect(
      projectReferenceInt({
        finalInt: cells.Q78.cached,
        flatDelta: 0,
        percentDelta: 0,
      }),
    ).toBe(248);
  });
  it("floors aggregate flat groups after awakening and preserves percentage precision", () => {
    // floor((3.3+3.3)*1.5)=9, not floor(3.3*1.5)+floor(3.3*1.5)=8.
    const totals = referenceEnchantTotals(
      { 4: 6.6, 5: 7.5, 10: 2.5, 308: 0.015, 146: 0.023 },
      5,
    );
    expect(totals[4]).toBe(9);
    expect(totals[5]).toBe(11);
    expect(totals[10]).toBe(3);
    expect(totals[308]).toBeCloseTo(0.0225, 12);
    expect(totals[146]).toBeCloseTo(0.0345, 12);
    expect(referenceEnchantTotals({ 5: 360 }, 9)[5]).toBe(684);
    expect(referenceEnchantTotals({ 5: 360 }, 8)[5]).toBe(648);
  });
  it("distinguishes an absent multiplier from explicitly entered0percent", () => {
    expect(() =>
      projectReferenceInt({ finalInt: 1250, flatDelta: 100, percentDelta: 0 }),
    ).toThrow(MissingIntMultiplierError);
    expect(
      projectReferenceInt({
        finalInt: 1250,
        flatDelta: 100,
        percentDelta: 0,
        increasePercent: 0,
      }),
    ).toBe(1350);
    expect(
      projectReferenceInt({ finalInt: 1250, flatDelta: 0, percentDelta: 0 }),
    ).toBe(1250);
  });
  it("combines flat and percentage changes in separate source buckets and rejects invalid inputs", () => {
    //1250=1000*1.25. New floor((1000+100)*1.35)=1485.
    expect(
      projectReferenceInt({
        finalInt: 1250,
        flatDelta: 100,
        percentDelta: 0.1,
        increasePercent: 25,
      }),
    ).toBe(1485);
    expect(
      projectReferenceInt({
        finalInt: 1250,
        flatDelta: -100,
        percentDelta: -0.1,
        increasePercent: 25,
      }),
    ).toBe(1035);
    expect(() =>
      projectReferenceInt({
        finalInt: 1250,
        flatDelta: 1,
        percentDelta: -2,
        increasePercent: 25,
      }),
    ).toThrow("มากกว่าศูนย์");
    expect(() =>
      projectReferenceInt({
        finalInt: 1,
        flatDelta: -100,
        percentDelta: 0,
        increasePercent: 25,
      }),
    ).toThrow("ติดลบ");
  });
  it("uses ROUNDDOWN toward zero, correcting only floating-point representation noise", () => {
    expect(referenceRoundDown(-4.9)).toBe(-4);
    expect(referenceRoundDown(27.999999)).toBe(27);
    expect(referenceRoundDown(0.58 * 100)).toBe(58);
    expect(() => referenceEnchantTotals({ 146: NaN }, 9)).toThrow();
  });
});
