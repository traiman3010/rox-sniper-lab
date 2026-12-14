import { describe, expect, it } from "vitest";
import type { CapturedRune } from "./character-profile";
import { evaluateFlatDexProbe, findOwnedRuneProbePairs } from "./owned-rune-calibration";

function rune(uid: string, attrs: [number, number][], more: Partial<CapturedRune> = {}): CapturedRune {
  return { uid, static_id: 604, level: 7, light: false, name: null, labels: [106, 406], deputyAttributeIds: [],
    attributes: attrs.map(([attrId, rawValue]) => ({ attrId, rawValue, name: { en: String(attrId), th: String(attrId) }, displayValue: rawValue, isPercentage: false })), ...more };
}
describe("owned Divinity controlled experiments", () => {
  it("sums repeated rolls and preserves unrelated changes for review", () => {
    const pairs = findOwnedRuneProbePairs([rune("1", [[5, 105], [5, 105], [309, 0.08], [22, 0.42]]), rune("2", [[5, 105], [309, 0.08], [146, 0.26]], { labels: [406, 106] })]);
    expect(pairs).toHaveLength(1); expect(pairs[0].kind).toBe("flatDex"); expect(pairs[0].relevantDelta).toBe(-105);
    expect(pairs[0].changes.map((d) => d.attrId)).toEqual([5, 22, 146]);
  });
  it("rejects mixed primary/attack changes and different level, label or light state", () => {
    const base = rune("1", [[5, 105]]);
    for (const other of [rune("2", [[5, 210], [49, 0.21]]), rune("2", [[5, 210], [3, 105]]),
      rune("2", [[5, 210]], { level: 6 }), rune("2", [[5, 210]], { light: true }), rune("2", [[5, 210]], { labels: [106, 206] })])
      expect(findOwnedRuneProbePairs([base, other])).toEqual([]);
  });
  it("does not turn absent roll values into a candidate or allow duplicated ownership", () => {
    expect(findOwnedRuneProbePairs([rune("1", []), rune("2", [[5, 105]])])).toEqual([]);
    expect(() => findOwnedRuneProbePairs([rune("1", [[5, 105]]), rune("1", [[5, 210]])])).toThrow("UID");
  });
  it("derives effective DEX sensitivity without asserting an ATK bucket", () => {
    const r = evaluateFlatDexProbe({ rawDexDelta: -105, a: { dex: 10000, patk: 1000000 },
      b: { dex: 9748, patk: 981352 }, repeatA: { dex: 10000, patk: 1000000 }, conditionsConfirmed: true });
    expect(r.dexMultiplier).toBeCloseTo(2.4); expect(r.effectiveDexIncreasePercent).toBeCloseTo(140);
    expect(r.atkPerFinalDex).toBeCloseTo(74); expect(r.atkMultiplier).toBeNull(); expect(r.canonicalIncreaseAtk).toBeNull();
  });
  it("blocks drift, incomplete conditions, zero differences and opposite stat movements", () => {
    const input = { rawDexDelta: -105, a: { dex: 10000, patk: 1000000 }, b: { dex: 9748, patk: 981352 }, repeatA: { dex: 10000, patk: 1000000 }, conditionsConfirmed: true };
    expect(() => evaluateFlatDexProbe({ ...input, repeatA: { ...input.a, patk: 1000001 } })).toThrow("ไม่เท่าเดิม");
    expect(() => evaluateFlatDexProbe({ ...input, conditionsConfirmed: false })).toThrow("ยืนยัน");
    expect(() => evaluateFlatDexProbe({ ...input, rawDexDelta: 0 })).toThrow("DEX ดิบ");
    expect(() => evaluateFlatDexProbe({ ...input, b: { dex: 9748, patk: 1000001 } })).toThrow("สวนทาง");
  });
});
