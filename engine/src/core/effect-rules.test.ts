import { describe, expect, it } from "vitest";
import {
  completedCardEffects,
  createEffectSelection,
  effectCoefficients,
  EFFECT_RULES,
  facewormCoefficient,
} from "./effect-rules";

describe("source-backed effect registry", () => {
  it("contains all eleven priorities with explicit unresolved server validation", () => {
    expect(EFFECT_RULES).toHaveLength(11);
    expect(new Set(EFFECT_RULES.map((r) => r.id)).size).toBe(11);
    expect(
      EFFECT_RULES.every(
        (r) => r.combatVerified === false && r.sourcePath && r.skillIds,
      ),
    ).toBe(true);
  });
  it("does not assume a proc branch or cooldown timing when creating a selection", () => {
    const flash = createEffectSelection("flash");
    expect(flash).toEqual({ id: "flash", enabled: false, improvedLevel: 0 });
  });
  it("resolves improved equipment ranks as seen in the supplied II tooltips", () => {
    expect(
      effectCoefficients({
        ...createEffectSelection("mystic"),
        improvedLevel: 2,
      }).neutralEnhancePerStack,
    ).toBe(6);
    expect(
      effectCoefficients({
        ...createEffectSelection("vesper"),
        improvedLevel: 2,
      }).attackPercentPerStack,
    ).toBe(9);
    expect(
      effectCoefficients({
        ...createEffectSelection("vesper"),
        improvedLevel: 2,
      }).finalDamageBonusPerStack,
    ).toBeCloseTo(4.8);
    expect(
      effectCoefficients({
        ...createEffectSelection("golden-orb"),
        improvedLevel: 2,
      }).finalDamageBonusPercent,
    ).toBe(21);
  });
  it("rejects a rank without client evidence", () => {
    expect(() =>
      effectCoefficients({
        ...createEffectSelection("mystic"),
        improvedLevel: 50,
      }),
    ).toThrow(/no source-backed/);
  });
  it("recognizes actual Ultraman and Tenma membership, not one representative card", () => {
    expect(
      completedCardEffects([10102048, 10103042, 10101136, 10105067]),
    ).toEqual(["ultraman"]);
    expect(completedCardEffects([10102048])).toEqual([]);
    expect(completedCardEffects([10101232, 10106156])).toEqual(["tenma"]);
  });
  it("preserves both refine-cap interpretations and allows measured coefficient", () => {
    const face = { ...createEffectSelection("faceworm"), weaponRefine: 12 };
    expect(facewormCoefficient(face, false)).toBeNull();
    expect(
      facewormCoefficient(
        { ...face, facewormRefineCap: "weapon-level-10" },
        false,
      ),
    ).toBeCloseTo(0.21);
    expect(
      facewormCoefficient(
        { ...face, facewormRefineCap: "ten-increments" },
        true,
      ),
    ).toBeCloseTo(0.754);
    expect(
      facewormCoefficient({ ...face, facewormCoefficient: 0.83 }, true),
    ).toBe(0.83);
  });
});
