import { describe, it, expect } from "vitest";
import {
  predictAttackStatSwap,
  createOwnedRuneStatModel,
} from "./owned-rune-stat-model";
import type { CharacterPreset } from "./character-profile";
import type { DivinityCatalog } from "./divinity-comparison";
import type { Catalog, Target } from "./types";

const model = {
  atkBucket: 1145015 / 149950,
  dexBucket: 2.69023746701847,
  dexAtkCoefficient: 10,
};
const input = {
  dex: 13027,
  patk: 1145015,
  ...model,
  flatDexDelta: 0,
  dexPercentDelta: 0,
  flatAtkDelta: 0,
  atkPercentDelta: 0,
};
function fixture() {
  const runes = Array.from({ length: 8 }, (_, i) => ({
    uid: String(i + 1),
    static_id: 100 + i,
    part: i + 1,
    slot: i + 1,
    level: 7,
    light: false,
    name: null,
    deputyAttributeIds: [],
    labels: [],
    attributes: [
      {
        attrId: 51,
        name: { en: "P.DEF", th: "P.DEF" },
        displayValue: 10,
        rawValue: 10,
        isPercentage: false,
      },
    ],
  }));
  const values: Record<number, number> = {
    5: 13027,
    10: 1145015,
    22: 900,
    71: 500,
    301: 100,
    377: 42,
    19: 12,
    146: 500,
    120: 200,
    110: 14,
    102: 9,
    30: 95,
  };
  const preset = {
    size: "Large",
    job: 1513,
    runes,
    stats: Object.entries(values).map(([id, value]) => ({
      id: Number(id),
      value,
    })),
    percentCalibration: {
      conditionalStatModel: {
        ...model,
        basis: "local probe",
        scope: "Large",
        canonicalPropertiesRecovered: false,
      },
    },
  } as unknown as CharacterPreset;
  const catalog = {
    types: runes.map((r) => ({
      id: r.static_id,
      part: r.part,
      quality: 4,
      lightId: 0,
    })),
    labels: [],
    lights: [],
  } as unknown as DivinityCatalog;
  const combat = {
    cards: [],
    elements: {
      order: [
        "Neutral",
        "Fire",
        "Water",
        "Wind",
        "Earth",
        "Poison",
        "Holy",
        "Shadow",
        "Ghost",
        "Undead",
      ],
      table: { Neutral: Array(10).fill(100) },
    },
  } as Pick<Catalog, "elements" | "cards">;
  const target = {
    id: "test",
    name: "test",
    element: "Neutral",
    race: "Formless",
    size: "Large",
    finalPdmgRed: 0,
  } as Target;
  return {
    preset,
    catalog,
    combat,
    scenario: {
      target,
      attackElement: "Neutral",
      bossRule: true,
      targetCritReduction: 0,
      targetFinalDamageReduction: 0,
    },
  };
}
describe("conditional source-bound Rune stat swaps", () => {
  it("reproduces the held-primary ATK% probe", () => {
    const result = predictAttackStatSwap({ ...input, atkPercentDelta: -0.18 });
    expect(result.patk).toBeCloseTo(1118024, 7);
    expect(result.dex).toBe(13027);
  });
  it("matches independently observed DEX%→P.ATK within one displayed point", () => {
    const result = predictAttackStatSwap({
      ...input,
      dex: 12366,
      patk: 1094707,
      dexBucket: 2.61023746701847,
      dexPercentDelta: 0.08,
    });
    expect(result.dex).toBeCloseTo(12745, 7);
    expect(Math.abs(result.patk - 1123648)).toBeLessThan(1);
  });
  it("handles joint flat/percent cross terms once", () => {
    const result = predictAttackStatSwap({
      dex: 100,
      patk: 1000,
      dexBucket: 2,
      atkBucket: 2,
      dexAtkCoefficient: 10,
      flatDexDelta: 10,
      dexPercentDelta: 1,
      flatAtkDelta: 0,
      atkPercentDelta: 0,
    });
    expect(result.dex).toBe(180);
    expect(result.patk).toBe(2600);
  });
  it("rejects nonfinite or nonpositive resulting buckets", () => {
    expect(() =>
      predictAttackStatSwap({ ...input, atkPercentDelta: -model.atkBucket }),
    ).toThrow();
    expect(() =>
      predictAttackStatSwap({ ...input, flatDexDelta: Infinity }),
    ).toThrow();
  });
  it("anchors actual final panel without adding existing bonuses again", () => {
    const f = fixture(),
      score = createOwnedRuneStatModel(
        f.preset,
        f.catalog,
        f.combat,
        f.scenario,
      ),
      before = JSON.stringify(f.preset);
    const r = score(f.preset.runes);
    expect(r.supported).toBe(true);
    if (r.supported) {
      expect(r.dex).toBe(13027);
      expect(r.patk).toBeCloseTo(1145015, 7);
      expect(r.rawDelta).toEqual({});
    }
    expect(JSON.stringify(f.preset)).toBe(before);
  });
  it("does not rank unknown primary conversions as zero", () => {
    const f = fixture(),
      next = structuredClone(f.preset.runes);
    next[0].attributes!.push({
      attrId: 6,
      name: { en: "LUK", th: "LUK" },
      displayValue: 105,
      rawValue: 105,
      isPercentage: false,
    });
    expect(
      createOwnedRuneStatModel(f.preset, f.catalog, f.combat, f.scenario)(next)
        .supported,
    ).toBe(false);
  });
  it("does not subtract the attacker's own damage reduction from outgoing damage", () => {
    const f = fixture(),
      a = createOwnedRuneStatModel(
        f.preset,
        f.catalog,
        f.combat,
        f.scenario,
      )(f.preset.runes);
    f.preset.stats.find((s) => s.id === 30)!.value = 0;
    const b = createOwnedRuneStatModel(
      f.preset,
      f.catalog,
      f.combat,
      f.scenario,
    )(f.preset.runes);
    expect(a).toEqual(b);
  });
  it("does not transfer Large measurements to another size", () => {
    const f = fixture();
    f.preset.size = "Small";
    f.scenario.target.size = "Small";
    expect(() =>
      createOwnedRuneStatModel(f.preset, f.catalog, f.combat, f.scenario),
    ).toThrow("สอบเทียบ");
  });
  it("rejects a level swap even with identical rolled totals and labels", () => {
    const f = fixture(),
      next = structuredClone(f.preset.runes);
    next[0].level = 0;
    expect(
      createOwnedRuneStatModel(f.preset, f.catalog, f.combat, f.scenario)(next)
        .supported,
    ).toBe(false);
  });
  it("does not silently apply the ordinary size factor to IgnoreSize cards", () => {
    const f = fixture();
    f.preset.gear = [
      { cards: [{ id: 10101043 }], extraCards: [] },
    ] as CharacterPreset["gear"];
    f.combat.cards = [
      { id: 10101043, effects: [{ typeId: 3 }] },
    ] as Catalog["cards"];
    expect(() =>
      createOwnedRuneStatModel(f.preset, f.catalog, f.combat, f.scenario),
    ).toThrow("IgnoreSize");
  });
});
