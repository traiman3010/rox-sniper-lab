import { describe, expect, it } from "vitest";
import { calibrateBaseAttack } from "./base-attack";

const sample = {
  patk: 651600,
  patkLoss: 12560,
  dexLoss: 200,
  increaseDex: 29.44,
  dexMeasurement: "total" as const,
};

describe("DEX measurement calibration", () => {
  it("recovers the original HTML measurement example without applying Increase DEX twice", () => {
    const result = calibrateBaseAttack(sample);
    expect(result.multiplier).toBeCloseTo(6.28, 12);
    expect(result.attackIncreasePercent).toBeCloseTo(528, 12);
    expect(Math.round(result.baseAttack)).toBe(103758);
    expect(result.finalDexLoss).toBe(200);
  });
  it("gives the same result for raw and final DEX losses", () => {
    const measured = { ...sample, patkLoss: 16257.664 };
    const raw = calibrateBaseAttack({ ...measured, dexMeasurement: "raw" });
    const final = calibrateBaseAttack({ ...measured, dexLoss: 258.88 });
    expect(raw.multiplier).toBeCloseTo(6.28, 12);
    expect(raw.baseAttack).toBeCloseTo(final.baseAttack, 8);
    expect(raw.finalDexLoss).toBeCloseTo(258.88, 8);
  });
  it("does not round the multiplier before recovering Base ATK", () => {
    const result = calibrateBaseAttack({ ...sample, patkLoss: 12567 });
    expect(result.multiplier).toBeCloseTo(6.2835, 12);
    expect(result.baseAttack * result.multiplier).toBeCloseTo(sample.patk, 8);
  });
  it.each([
    { dexLoss: 0 },
    { patkLoss: -1 },
    { patk: 0 },
    { increaseDex: -100 },
    { dexLoss: Infinity },
    { patkLoss: NaN },
  ])("rejects incomplete or impossible measurements: %j", (invalid) => {
    expect(() => calibrateBaseAttack({ ...sample, ...invalid })).toThrow();
  });
});
