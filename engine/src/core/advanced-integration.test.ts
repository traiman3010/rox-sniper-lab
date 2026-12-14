import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { defaultBuild, gearSlots } from "./model";
import { fillCardSet } from "./card-loadout";
import { calculate, critDamage } from "./damage";
import { parseBuild, validateCatalog, loadoutWarnings } from "./storage";
import { combatLabInput, runCombatLab } from "./combat-lab";
import { createEffectSelection, effectRule } from "./effect-rules";
import type { Build, Catalog, Target } from "./types";
const data = (n: string) =>
  JSON.parse(readFileSync(n === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${n}.json`, "utf8"));
const c: Catalog = {
  equipment: data("equipment"),
  cards: data("cards"),
  skills: data("skills"),
  targets: data("monsters").map((t: Target) => ({
    ...t,
    id: `${t.name}:${t.level}`,
  })),
  enchants: data("enchants"),
  elements: data("elements"),
  audit: data("legacy-audit"),
  meta: data("meta"),
  mechanics: data("skill-mechanics"),
};
const lab = (b: Build) => {
  b.lab.duration = 10;
  b.lab.runs = 1;
  return b;
};
describe("new calculator integration and migration", () => {
  it("preserves old v1 stats, cards and results with new features disabled", () => {
    const build = defaultBuild();
    build.cards = [{ id: 10101136, slot: "weapon" }];
    const legacy = JSON.parse(JSON.stringify(build));
    for (const key of [
      "revision",
      "statSources",
      "slotConfiguration",
      "mechanics",
      "lab",
    ])
      delete legacy[key];
    for (const key of ["headTop", "headMiddle", "headLower"])
      delete legacy.gear[key];
    const next = parseBuild(legacy);
    expect(next.stats).toEqual(build.stats);
    expect(next.cards[0].propertyLevel).toBe(1);
    expect(next.gear.headTop).toBe(0);
    expect(next.mechanics.enabled).toBe(false);
    expect(calculate(next, c).dps).toBe(calculate(build, c).dps);
    expect(validateCatalog(next, c)).toBe(next);
  });
  it("does not add card and enchant Property again when final stats include it", () => {
    const build = defaultBuild(),
      baseline = calculate(build, c);
    const card = c.cards.find((card) =>
      card.effects.some((e) =>
        e.propertyLevels?.some((p) =>
          p.attributes.some((a) => a.attrId === 22),
        ),
      ),
    )!;
    build.cards = [{ id: card.id, slot: "weapon", propertyLevel: 1 }];
    build.enchants = [
      {
        index: c.enchants.findIndex((e) => e.type === "dex"),
        level: 10,
        awakening: 1,
        enabled: true,
      },
    ];
    const added = calculate(build, c);
    expect(added.criticalHit).toBeGreaterThan(baseline.criticalHit);
    build.statSources = { cards: "included", enchants: "included" };
    expect(calculate(build, c).criticalHit).toBe(baseline.criticalHit);
  });
  it("separates normal and Precision hit rates without altering combined DPS", () => {
    const build = defaultBuild();
    build.combat.precision = true;
    build.combat.precisionUptime = 50;
    build.combat.precisionAttackRate = 2;
    build.skillLevels["1512009"] = 1;
    const r = calculate(build, c),
      normal = r.components.find((p) => p.id === "normal")!,
      precision = r.components.find((p) => p.id === "precision")!;
    expect(normal.eventsPerSecond).toBe(0.5);
    expect(precision.eventsPerSecond).toBe(3);
    expect(normal.hit).not.toBe(precision.hit);
    expect(normal.dps + precision.dps).toBeCloseTo(r.dps, 5);
  });
  it("applies selected source stats but excludes learned final-panel skills", () => {
    const build = defaultBuild();
    build.skillLevels = { "1510124": 10, "1512007": 10 };
    build.mechanics.enabled = true;
    build.mechanics.applyPanelStats = true;
    build.mechanics.fearBreezeStacks = 6;
    build.mechanics.includedInPanelSkillIds = [1510124];
    const r = calculate(build, c);
    expect(r.delta.patk).toBe(0);
    expect(r.delta.finalPhysicalBonus).toBe(90);
    build.mechanics.applyPanelStats = false;
    expect(calculate(build, c).delta.finalPhysicalBonus).toBe(0);
  });
  it("never adds a tooltip Precision packet on unchanged normal attacks", () => {
    const build = defaultBuild();
    build.skillLevels["1512009"] = 10;
    build.mechanics.enabled = true;
    build.mechanics.allowTooltipDamageModels = true;
    build.mechanics.activeSkillIds = [1512009];
    build.mechanics.castsPerSecond = { "1512009": 1 };
    expect(calculate(build, c).components).toHaveLength(1);
    expect(calculate(build, c).warnings.join(" ")).toContain("Precision");
  });
  it("reports card capacity and placement conflicts and accepts head-card assignments", () => {
    const build = defaultBuild();
    build.gear.headTop = c.equipment.find(
      (e) => e.equipmentType === 601 && (e.cardHoles.maxHoles ?? 0) > 0,
    )!.id;
    build.cards = [{ id: 10105067, slot: "headTop", propertyLevel: 1 }];
    expect(loadoutWarnings(build, c)).toEqual([]);
    build.cards[0].slot = "weapon";
    expect(loadoutWarnings(build, c).join(" ")).toContain("ผิดช่อง");
    build.slotConfiguration.weapon.openedCardSlots = 0;
    expect(loadoutWarnings(build, c).join(" ")).toContain("เปิด 0");
  });
  it("rejects invalid simulation, source-level and imported skill fields", () => {
    const b = defaultBuild();
    expect(() =>
      parseBuild({ ...b, lab: { ...b.lab, duration: 0 } }),
    ).toThrow();
    expect(() =>
      parseBuild({
        ...b,
        cards: [{ id: 10105067, slot: "headTop", propertyLevel: 0 }],
      }),
    ).toThrow();
    expect(() =>
      validateCatalog(
        { ...b, mechanics: { ...b.mechanics, activeSkillIds: [999] } },
        c,
      ),
    ).toThrow();
    expect(() =>
      validateCatalog(
        {
          ...b,
          mechanics: { ...b.mechanics, castsPerSecond: { "15000217": 0.1 } },
        },
        c,
      ),
    ).not.toThrow();
  });
});
describe("atomic card set placement", () => {
  const equipped = () => {
    const b = defaultBuild();
    for (const slot of gearSlots)
      b.gear[slot.id] = c.equipment.find(
        (e) =>
          (slot.types as readonly number[]).includes(e.equipmentType) &&
          (e.cardHoles.maxHoles ?? 0) > 0,
      )!.id;
    return b;
  };
  it("places all Ultraman members in valid open slots without mutating the build", () => {
    const b = equipped(),
      before = JSON.stringify(b),
      result = fillCardSet(b, c, "ultraman");
    expect(result.error).toBeNull();
    for (const member of effectRule("ultraman").members!)
      expect(result.cards.filter((p) => p.id === member.id)).toHaveLength(
        member.count,
      );
    expect(loadoutWarnings({ ...b, cards: result.cards }, c)).toEqual([]);
    expect(JSON.stringify(b)).toBe(before);
  });
  it("rolls back the entire insertion if a required head slot is unavailable", () => {
    const b = equipped();
    b.gear.headTop = 0;
    b.gear.headMiddle = 0;
    b.gear.headLower = 0;
    const result = fillCardSet(b, c, "ultraman");
    expect(result.error).not.toBeNull();
    expect(result.cards).toEqual(b.cards);
  });
  it("preserves existing cards and does not duplicate completed set members", () => {
    const b = equipped();
    b.cards = fillCardSet(b, c, "ultraman").cards;
    const result = fillCardSet(b, c, "ultraman");
    expect(result.error).toBeNull();
    expect(result.cards).toEqual(b.cards);
  });
});
describe("timeline adapter", () => {
  it("requires an eligible actual status for Hurt Mind instead of a generic debuff flag", () => {
    const b = lab(defaultBuild());
    b.lab.statuses = ["debuff"];
    b.lab.effects = [
      {
        ...createEffectSelection("hurt-mind"),
        enabled: true,
        chancePercent: 100,
        stackExpiry: "refresh-all",
        cooldownStarts: "trigger",
      },
    ];
    const generic = runCombatLab(b, c);
    expect(
      generic.firstRun.effects.find((e) => e.id === "hurt-mind")!.triggers,
    ).toBe(0);
    b.lab.statuses = ["bleed"];
    expect(
      runCombatLab(b, c).firstRun.effects.find((e) => e.id === "hurt-mind")!
        .triggers,
    ).toBeGreaterThan(0);
  });
  it("matches steady normal damage without buffs and preserves the original build", () => {
    const b = lab(defaultBuild()),
      before = JSON.stringify(b),
      expected = calculate(b, c);
    const r = runCombatLab(b, c);
    expect(r.meanDps).toBeCloseTo(expected.dps, 5);
    expect(r.firstRun.components[0].hits).toBe(10);
    expect(JSON.stringify(b)).toBe(before);
  });
  it("excludes incomplete sets until hypothetical mode is chosen", () => {
    const b = lab(defaultBuild());
    b.lab.effects = [
      {
        ...createEffectSelection("tiger"),
        enabled: true,
        cooldownStarts: "trigger",
      },
    ];
    expect(combatLabInput(b, c).input.effects[0].enabled).toBe(false);
    b.lab.enforceLoadout = false;
    expect(combatLabInput(b, c).input.effects[0].enabled).toBe(true);
  });
  it("counts Faceworm from normal Neutral crit only with Precision arrows separate", () => {
    const b = lab(defaultBuild());
    b.lab.enforceLoadout = false;
    b.combat.precision = true;
    b.combat.precisionUptime = 50;
    b.combat.precisionAttackRate = 2;
    b.skillLevels["1512009"] = 1;
    b.lab.effects = [{ ...createEffectSelection("faceworm"), enabled: true }];
    const r = runCombatLab(b, c).firstRun,
      normal = r.components.find((p) => p.id === "normal")!,
      extra = r.components.find((p) => p.id === "effect:faceworm")!;
    expect(normal.hits).toBe(5);
    expect(r.components.find((p) => p.id === "precision")!.hits).toBe(30);
    expect(extra.hits).toBe(5);
    expect(extra.damage).toBeCloseTo(normal.damage * 0.1, 5);
  });
  it("recomputes Tiger critical coefficient including flat P.DMG", () => {
    const b = lab(defaultBuild());
    b.stats.physicalBonus = 200000;
    b.lab.enforceLoadout = false;
    b.lab.effects = [
      {
        ...createEffectSelection("tiger"),
        enabled: true,
        manualIntervals: [{ start: 0, end: 10, stacks: 25 }],
      },
    ];
    const t = c.targets.find((t) => t.id === b.targetId)!,
      d = { ...b.delta, critDamage: 200 };
    const expected = critDamage(b, c, t, d).hit;
    const r = runCombatLab(b, c);
    expect(r.meanDps).toBeCloseTo(expected, 4);
    expect(r.meanDps / calculate(b, c).dps).toBeLessThan(11 / 9);
  });
  it("starts with no snapshot stacks and adds only the timeline's Mystic stacks", () => {
    const b = lab(defaultBuild());
    b.effects.mysticStacks = 20;
    b.lab.effects = [
      {
        ...createEffectSelection("mystic"),
        enabled: true,
        manualIntervals: [{ start: 0, end: 10, stacks: 20 }],
      },
    ];
    expect(runCombatLab(b, c).meanDps).toBeCloseTo(calculate(b, c).dps, 4);
    b.lab.effects = [];
    const clean = structuredClone(b);
    clean.effects.mysticStacks = 0;
    expect(runCombatLab(b, c).meanDps).toBeCloseTo(calculate(clean, c).dps, 4);
  });
  it("keeps measured summon damage fixed and generates it from normal/Precision arrows only", () => {
    const b = lab(defaultBuild());
    b.combat.falcon = true;
    b.combat.falconHit = 123;
    b.combat.falconChance = 100;
    b.stats.attackRate = 2;
    b.lab.enforceLoadout = false;
    b.lab.effects = [
      {
        ...createEffectSelection("flash"),
        enabled: true,
        flashDamageBucket: "independent",
        manualIntervals: [{ start: 0, end: 10, stacks: 1 }],
      },
    ];
    const r = runCombatLab(b, c).firstRun,
      bird = r.components.find((p) => p.id === "bird")!;
    expect(bird.hits).toBe(20);
    expect(bird.damage).toBe(2460);
    expect(
      combatLabInput(b, c).input.components!.find((p) => p.id === "bird")!
        .triggeredBy!.sourceIds,
    ).toEqual(["normal", "precision"]);
  });
});
describe("measured Shadow packets", () => {
  it("replaces a provisional Shadow proc with measured damage rather than counting both", () => {
    const b = defaultBuild();
    b.mechanics.enabled = true;
    b.mechanics.allowTooltipDamageModels = true;
    b.mechanics.shadowNodeLevels = { "15000217": 1 };
    b.mechanics.castsPerSecond = { "15000217": 1 };
    expect(
      calculate(b, c).components.some((p) => p.id === "skill:15000217"),
    ).toBe(true);
    b.extraProcs = [
      {
        id: "measured-shadow",
        name: "Shadow measured",
        sourceSkillId: 15000217,
        category: "skill",
        element: "Neutral",
        damage: 123,
        rate: 2,
        enabled: true,
      },
    ];
    expect(() => validateCatalog(parseBuild(b), c)).not.toThrow();
    const r = calculate(b, c);
    expect(r.components.some((p) => p.id === "skill:15000217")).toBe(false);
    expect(r.components.find((p) => p.name === "Shadow measured")!.dps).toBe(
      246,
    );
  });
});
