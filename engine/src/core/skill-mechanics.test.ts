import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { defaultBuild, emptyDelta } from "./model";
import { defaultRuntimeSkillState, evaluateSkillMechanics, mechanicFactor } from "./skill-mechanics";
import type { RuntimeSkillState, SkillMechanicsCatalog } from "./skill-mechanics";

const catalog: SkillMechanicsCatalog = JSON.parse(readFileSync("../data/skill-mechanics.json", "utf8"));
const state = (patch: Partial<RuntimeSkillState> = {}): RuntimeSkillState => ({
  ...defaultRuntimeSkillState(), enabled: true, ...patch,
});

describe("version-pinned complete Archer mechanics", () => {
  it("represents every source skill and every Longbow Shadow node without claiming server validation", () => {
    expect(catalog.baseline).toBe("4.2.5.260928.2");
    expect(catalog.skills).toHaveLength(61);
    expect(new Set(catalog.skills.map((s) => s.id)).size).toBe(61);
    expect(catalog.shadowNodes).toHaveLength(58);
    expect(catalog.shadowWeapons.every((w) => w.weaponTypes.includes(305))).toBe(true);
    expect(catalog.talents).toHaveLength(18);
    expect(catalog.skills.every((s) => s.validation.includes("server-unvalidated"))).toBe(true);
    expect(catalog.skills.find((s) => s.id === 1513009)?.unknowns.join(" ")).toContain("2200%");
  });
  it("rejects levels outside their source domain instead of silently taking a neighboring level", () => {
    expect(mechanicFactor(catalog, 1512009, 1, 2)).toBe(60);
    expect(mechanicFactor(catalog, 1512009, 10, 2)).toBe(240);
    expect(mechanicFactor(catalog, 1512009, 11, 2)).toBeNull();
    expect(mechanicFactor(catalog, 1512009, 1.5, 2)).toBeNull();
    expect(mechanicFactor(catalog, 1513015, 10, 1)).toBeNull();
  });
  it("keeps existing builds unchanged until enabled and rejects mixed patch data", () => {
    const build = defaultBuild();
    build.skillLevels = { "1510124": 10, "1512007": 10 };
    expect(evaluateSkillMechanics(build, catalog).delta).toEqual(emptyDelta());
    expect(evaluateSkillMechanics(build, catalog).packets).toEqual([]);
    const mixed = evaluateSkillMechanics(build, { ...catalog, baseline: "4.3.0.261012.2" }, state({ applyPanelStats: true }));
    expect(mixed.delta).toEqual(emptyDelta());
    expect(mixed.warnings[0]).toContain("baseline");
  });
  it("prevents learned panel stats from being counted twice and clamps source stacks", () => {
    const build = defaultBuild();
    build.skillLevels = { "1510124": 10, "1512007": 10 };
    const before = JSON.stringify(build);
    const excluded = evaluateSkillMechanics(build, catalog, state({ fearBreezeStacks: 99 }));
    expect(excluded.delta).toEqual(emptyDelta());
    expect(excluded.statContributions.find((x) => x.skillId === 1512007)?.delta.finalPhysicalBonus).toBe(90);
    const explicit = evaluateSkillMechanics(build, catalog, state({ applyPanelStats: true, includedInPanelSkillIds: [1510124], fearBreezeStacks: 99 }));
    expect(explicit.delta.finalPhysicalBonus).toBe(90);
    expect(explicit.delta.patk).toBe(0);
    expect(JSON.stringify(build)).toBe(before);
  });
  it("distinguishes Vulture's Eye nearby-target branch from its unresolved penalty", () => {
    const build = defaultBuild();
    build.skillLevels = { "1500124": 5 };
    const one = evaluateSkillMechanics(build, catalog, state({ applyPanelStats: true, nearbyRelevantEnemies: 1 }));
    expect(one.delta.finalDamageBonus).toBe(30);
    const many = evaluateSkillMechanics(build, catalog, state({ applyPanelStats: true, nearbyRelevantEnemies: 2 }));
    expect(many.delta.finalDamageBonus).toBe(0);
    expect(many.warnings.join(" ")).toContain("disagree");
  });
  it("requires explicit True Sight branch inputs and preserves equality uncertainty", () => {
    const build = defaultBuild();
    build.skillLevels = { "1511124": 10 };
    const unknown = evaluateSkillMechanics(build, catalog, state({ applyPanelStats: true, trueSightActive: true }));
    expect(unknown.delta.atkPercent).toBe(0);
    expect(unknown.pveDamageBonus).toBe(20);
    const crit = evaluateSkillMechanics(build, catalog, state({ applyPanelStats: true, trueSightActive: true, finalPhysicalPenetration: 50, critDamageBonus: 700 }));
    expect(crit.delta.atkPercent).toBe(50);
    expect(crit.delta.critDamage).toBe(100);
    const equal = evaluateSkillMechanics(build, catalog, state({ applyPanelStats: true, trueSightActive: true, finalPhysicalPenetration: 50, critDamageBonus: 100 }));
    expect(equal.delta.atkPercent).toBe(0);
    expect(equal.warnings.join(" ")).toContain("equality");
  });
  it("treats Double Strafe factor as a combined total and Precision as a three-arrow replacement", () => {
    const build = defaultBuild();
    build.skillLevels = { "1500121": 10, "1512009": 10 };
    const result = evaluateSkillMechanics(build, catalog, state({ allowTooltipDamageModels: true, activeSkillIds: [1500121, 1512009], castsPerSecond: { "1500121": 0.1, "1512009": 1 } }));
    const double = result.packets.find((p) => p.skillId === 1500121)!;
    expect(double.coefficient).toBe(2.4);
    expect(double.flatDamage).toBe(2100);
    expect(double.hitsPerActivation).toBe(1);
    const precision = result.packets.find((p) => p.skillId === 1512009)!;
    expect(precision.coefficient).toBe(2.4);
    expect(precision.hitsPerActivation).toBe(3);
    expect(precision.canCrit).toBe(true);
    expect(precision.warnings.join(" ")).toContain("replace");
  });
  it("models Hawk DEX replacement while retaining the unknown bird critical condition", () => {
    const build = defaultBuild();
    build.stats.dex = 8000;
    build.stats.int = 300;
    build.skillLevels = { "1510122": 10, "1510124": 10, "1513002": 1 };
    const result = evaluateSkillMechanics(build, catalog, state({ allowTooltipDamageModels: true, birdAvailable: true }));
    const falcon = result.packets.find((p) => p.skillId === 1510122)!;
    expect(falcon.coefficient).toBe(1.1);
    expect(falcon.flatDamage).toBe(0);
    expect(falcon.basisValue).toBeCloseTo(80 + 8000 * 2 + Math.pow(8000 / 8, 1.8) + 300 * 2);
    expect(falcon.canCrit).toBeNull();
    expect(falcon.eventsPerSecond).toBeNull();
    expect(falcon.ignoreSize).toBe(true);
  });
  it("uses source chance increments but does not invent Nature Friendly selection or proc rates", () => {
    const build = defaultBuild();
    build.skillLevels = { "1510122": 10, "1511134": 1, "1513003": 10, "1512004": 10, "1513012": 10 };
    const result = evaluateSkillMechanics(build, catalog, state({ birdAvailable: true, wolfFollowing: true, shadowNodeLevels: { "15000258": 7 } }));
    expect(result.procRules.find((p) => p.skillId === 1510122)?.chance).toBeCloseTo(0.21);
    expect(result.procRules.find((p) => p.skillId === 1512004)?.chance).toBeCloseTo(0.163);
    expect(result.procRules.find((p) => p.skillId === 1513003)?.chance).toBeCloseTo(0.44);
    expect(result.procRules.find((p) => p.skillId === 1513003)?.cooldownSeconds).toBeCloseTo(2.3);
    expect(result.procRules.every((p) => p.eventsPerSecond === null)).toBe(true);
    expect(result.packets).toHaveLength(0);
  });
  it("keeps ambiguous active formulas manual and suppresses false longbow Wind Walk damage bonuses", () => {
    const build = defaultBuild();
    build.skillLevels = { "1512010": 10, "1512005": 10, "1513009": 10, "1511123": 10 };
    const result = evaluateSkillMechanics(build, catalog, state({ allowTooltipDamageModels: true, activeSkillIds: [1512010, 1512005, 1513009, 1511123], applyPanelStats: true }));
    expect(result.packets).toHaveLength(0);
    expect(result.delta).toEqual(emptyDelta());
    expect(result.unresolvedSkillIds).toEqual(expect.arrayContaining([1512010, 1512005, 1513009]));
  });
  it("keeps upgraded/basic Shadow proc alternatives from adding twice", () => {
    const build = defaultBuild();
    const result = evaluateSkillMechanics(build, catalog, state({ shadowNodeLevels: { "15000217": 10, "15000219": 10 } }));
    expect(result.procRules.find((p) => p.name === "Shadow Double Strafe")).toBeUndefined();
    expect(result.warnings.join(" ")).toContain("stacking unknown");
  });
  it("uses Shadow's specified proc level even when the base skill is not learned", () => {
    const build = defaultBuild();
    const result = evaluateSkillMechanics(build, catalog, state({ allowTooltipDamageModels: true,
      shadowNodeLevels: { "15000217": 10 }, castsPerSecond: { "15000217": 0.3 } }));
    const packet = result.packets.find((p) => p.skillId === 15000217)!;
    expect(packet.coefficient).toBe(2.4);
    expect(packet.flatDamage).toBe(2100);
    expect(packet.hitsPerActivation).toBe(1);
    expect(packet.eventsPerSecond).toBe(0.3);
    expect(packet.canCrit).toBe(true);
    expect(build.skillLevels).toEqual({});
  });
  it("converts Shadow raw percentage units but does not add property stats already in the panel", () => {
    const build = defaultBuild();
    const picks = { "15000201": 50, "15000212": 50 };
    const excluded = evaluateSkillMechanics(build, catalog, state({ shadowNodeLevels: picks }));
    expect(excluded.delta).toEqual(emptyDelta());
    const applied = evaluateSkillMechanics(build, catalog, state({ shadowNodeLevels: picks, applyPanelStats: true }));
    expect(applied.delta.dex).toBe(150);
    expect(applied.delta.finalPhysicalBonus).toBe(90);
  });
  it("separates Arrow Storm initial hit and periodic zone rather than multiplying the impact six times", () => {
    const build = defaultBuild();
    build.skillLevels = { "1512006": 10 };
    const result = evaluateSkillMechanics(build, catalog, state({ allowTooltipDamageModels: true, activeSkillIds: [1512006], castsPerSecond: { "1512006": 0.1 } }));
    expect(result.packets.map((p) => [p.coefficient, p.hitsPerActivation])).toEqual([[12, 1], [4, 6]]);
  });
});
