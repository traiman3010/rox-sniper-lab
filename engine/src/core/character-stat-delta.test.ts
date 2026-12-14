import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { defaultBuild } from "./model";
import { profileStat, type CharacterReview } from "./character-profile";
import {
  projectCharacterStatChanges,
  emptyCharacterStatChanges,
} from "./character-stat-delta";
const profile = () =>
  JSON.parse(
    readFileSync("research/fixtures/local-character-20261014.json", "utf8"),
  ) as CharacterReview;
const fixture = () => {
  const preset = profile().presets.find((p) => p.size === "Large")!,
    build = defaultBuild();
  build.stats.patk = profileStat(preset, 10)!;
  build.stats.dex = profileStat(preset, 5)!;
  build.stats.atkMultiplier =
    preset.percentCalibration!.conditionalStatModel.atkBucket;
  return { preset, build };
};
describe("actual panel conditional stat differences", () => {
  it("keeps a no-change baseline bit-identical without mutating either source", () => {
    const { preset, build } = fixture(),
      before = structuredClone([preset, build]);
    expect(
      projectCharacterStatChanges(preset, build, emptyCharacterStatChanges())
        .build,
    ).toEqual(build);
    expect([preset, build]).toEqual(before);
  });
  it("uses actual Large calibration for flat and percentage DEX including cross terms", () => {
    const { preset, build } = fixture(),
      model = preset.percentCalibration!.conditionalStatModel;
    const changes = {
      ...emptyCharacterStatChanges(),
      flatDex: 105,
      dexPercentPoints: 8,
      atkPercentPoints: 18,
    };
    const out = projectCharacterStatChanges(preset, build, changes).build;
    const dex =
      (build.stats.dex / model.dexBucket + 105) * (model.dexBucket + 0.08);
    expect(out.stats.dex).toBeCloseTo(dex, 8);
    expect(out.stats.patk).toBeCloseTo(
      (build.stats.patk / model.atkBucket + (dex - build.stats.dex) * 10) *
        (model.atkBucket + 0.18),
      5,
    );
    expect(out.stats.patk).toBeGreaterThan(build.stats.patk);
  });
  it("keeps arrow enhancement separate from Neutral summon enhancement", () => {
    const { preset, build } = fixture();
    build.attackElement = "Fire";
    const out = projectCharacterStatChanges(preset, build, {
      ...emptyCharacterStatChanges(),
      neutralEnhancePoints: 20,
      critDamagePoints: 42,
    }).build;
    expect(out.stats.elementEnhance).toBe(build.stats.elementEnhance);
    expect(out.stats.neutralEnhance).toBe(build.stats.neutralEnhance + 20);
    expect(out.stats.critDamage).toBe(build.stats.critDamage + 42);
  });
  it("rejects another panel, stale calibration, nonfinite and impossible projected stats", () => {
    const { preset, build } = fixture();
    const changes = { ...emptyCharacterStatChanges(), flatDex: 105 };
    build.stats.dex++;
    expect(() => projectCharacterStatChanges(preset, build, changes)).toThrow(
      "ตั้งต้น",
    );
    build.stats.dex--;
    preset.percentCalibration!.referenceSource.sha256 = "stale";
    expect(() => projectCharacterStatChanges(preset, build, changes)).toThrow(
      "ผูกกับฐาน",
    );
    expect(() =>
      projectCharacterStatChanges(preset, build, {
        ...emptyCharacterStatChanges(),
        critDamagePoints: NaN,
      }),
    ).toThrow("จำกัด");
    expect(() =>
      projectCharacterStatChanges(preset, build, {
        ...emptyCharacterStatChanges(),
        critDamagePoints: -1e9,
      }),
    ).toThrow("ขอบเขต");
  });
});
