import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { defaultShadowEventScenario, shadowSkillHit } from "./shadow-events";
import {
  characterComparisonRequest,
  compareCharacterStatChanges,
  prepareCharacterCombatInput,
} from "./character-combat-comparison";
import { emptyCharacterStatChanges } from "./character-stat-delta";
import { emptyCombatModifiers, simulateCombat } from "./combat-simulation";
import type { CharacterReview } from "./character-profile";
import type { CharacterCombatScenario } from "./character-combat";
import type { Catalog, Target } from "./types";
import { critDamage } from "./damage";
import { defaultWindhawkEventScenario } from "./windhawk-events";

const data = (name: string) =>
  JSON.parse(readFileSync(name === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${name}.json`, "utf8"));
function fixture() {
  const profile = data("local-character") as CharacterReview;
  const preset = profile.presets.find((p) => p.size === "Large")!;
  const catalog: Catalog = {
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
  const scenario: CharacterCombatScenario = {
    target: catalog.targets.find((t) => t.id === "Gloom Under Night:160")!,
    attackElement: "Neutral",
    bossRule: true,
    targetCritReduction: 0,
    targetFinalDamageReduction: 0,
    targetKind: "MVP",
    attackRate: 5,
    effectiveCritChance: 100,
    animals: {
      falcon: true,
      warg: true,
      birdCanCrit: false,
      wargFollowing: true,
    },
    shadow: defaultShadowEventScenario(),
    seed: 7,
  };
  const prepare = () =>
    characterComparisonRequest(
      profile,
      preset,
      catalog,
      scenario,
      emptyCharacterStatChanges(),
      3,
    );
  return { profile, preset, catalog, scenario, prepare };
}
const inputOf = (f: ReturnType<typeof fixture>) =>
  f.prepare().request.baseline.input;

describe("source-bound Shadow attack experiment", () => {
  it("keeps Shadow opt-in and actual final panel/inventory unchanged", () => {
    const f = fixture(),
      original = JSON.stringify(f.profile);
    f.scenario.shadow = undefined;
    expect(inputOf(f).components?.some((c) => c.id.startsWith("shadow:"))).toBe(
      false,
    );
    f.scenario.shadow = defaultShadowEventScenario();
    const prepared = f.prepare(),
      input = prepared.request.baseline.input;
    expect(
      input.components?.find((c) => c.id === "shadow:double-strafe"),
    ).toMatchObject({
      label: "Shadow · Double Strafe Lv.7",
      triggeredBy: { chancePercent: 38 },
      critChance: 100,
    });
    expect(
      input.components?.find((c) => c.id === "shadow:focused-shot"),
    ).toMatchObject({
      label: "Shadow · Focused Shot Lv.5",
      triggeredBy: { chancePercent: 30 },
      critChance: 100,
    });
    expect(input.targetDebuffs).toEqual([]);
    expect(prepared.baseline.stats.patk).toBe(1145015);
    expect(prepared.baseline.stats.dex).toBe(13027);
    expect(f.profile.ownedRunes).toHaveLength(f.profile.inventoryCounts.divinity);
    expect(JSON.stringify(f.profile)).toBe(original);
    expect(prepared.request.context.scenarioKey.length).toBeLessThan(1025);
  });
  it("uses the Shadow-specified cast level and DS combined total exactly once", () => {
    const f = fixture(),
      prepared = f.prepare(),
      build = prepared.baseline;
    const ds = prepared.request.baseline.input.components!.find(
      (c) => c.id === "shadow:double-strafe",
    )!;
    const main = critDamage(build, f.catalog, f.scenario.target);
    const panelFlat =
      build.stats.physicalBonus * (1 + build.stats.physicalBonusPercent / 100);
    const expected =
      ((build.stats.patk * 1.95 + 1590) * main.factors[0].value + panelFlat) *
      main.chain;
    expect(ds.hit).toBeCloseTo(expected, 5);
    expect(ds.hit).not.toBeCloseTo(expected * 2, 1);
    // Ordinary learned skills are not substituted for a Shadow cast level.
    build.skillLevels["1500121"] = 1;
    expect(
      shadowSkillHit(
        build,
        f.catalog,
        f.scenario.target,
        { coefficient: 1.95, flat: 1590 },
        "included",
        emptyCombatModifiers(),
      ),
    ).toBeCloseTo(ds.hit, 5);
  });
  it("keeps separate critical permission and parent RNG: Shadow crits do not turn animals critical", () => {
    const f = fixture(),
      withShadow = simulateCombat(inputOf(f));
    f.scenario.shadow = undefined;
    const withoutShadow = simulateCombat(inputOf(f));
    for (const id of ["normal", "bird", "wolf"]) {
      const a = withShadow.components.find((c) => c.id === id)!;
      const b = withoutShadow.components.find((c) => c.id === id)!;
      expect(a).toEqual(b);
      if (id !== "normal") expect(a.criticalHits).toBe(0);
    }
    for (const id of ["shadow:double-strafe", "shadow:focused-shot"]) {
      const c = withShadow.components.find((c) => c.id === id)!;
      expect(c.hits).toBeGreaterThan(0);
      expect(c.criticalHits).toBe(c.hits);
    }
  });
  it("equal complete scenarios remain exact index100/diff0 and partial coverage is explicit", async () => {
    const f = fixture();
    f.scenario.windhawk = defaultWindhawkEventScenario();
    f.scenario.shadow!.debuffs = "source-scenario";
    f.scenario.shadow!.focusedMarksFromShadow = true;
    const output = await compareCharacterStatChanges(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
      emptyCharacterStatChanges(),
      3,
    );
    expect(output.result.total?.dps.diffPercent).toBe(0);
    expect(output.result.total?.dps.candidateIndex).toBe(100);
    expect(output.result.coverage.status).toBe("partial");
    expect(output.unresolved.join(" ")).toContain("server bucket");
    expect(output.unresolved.join(" ")).toContain("Wolf");
    expect(f.prepare().request.context.scenarioKey.length).toBeLessThan(1025);
  });
  it("Crit DMG changes both eligible Shadow attacks without giving that sensitivity to noncritical animals", async () => {
    const f = fixture();
    const output = await compareCharacterStatChanges(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
      { ...emptyCharacterStatChanges(), critDamagePoints: 42 },
      3,
    );
    for (const id of ["normal", "shadow:double-strafe", "shadow:focused-shot"])
      expect(
        output.result.components.find((c) => c.id === id)!.dps.diffPercent,
      ).toBeGreaterThan(0);
    for (const id of ["bird", "wolf"])
      expect(
        output.result.components.find((c) => c.id === id)!.dps.diffPercent,
      ).toBe(0);
  });
  it("exposes an explicit flat-critical bucket and preserves Flat P.DMG only once", () => {
    const f = fixture(),
      build = f.prepare().baseline;
    const included = shadowSkillHit(
      build,
      f.catalog,
      f.scenario.target,
      { coefficient: 1.95, flat: 1590 },
      "included",
      emptyCombatModifiers(),
    );
    const excluded = shadowSkillHit(
      build,
      f.catalog,
      f.scenario.target,
      { coefficient: 1.95, flat: 1590 },
      "excluded",
      emptyCombatModifiers(),
    );
    const main = critDamage(build, f.catalog, f.scenario.target);
    expect(included - excluded).toBeCloseTo(
      1590 * (main.factors[0].value - 1) * main.chain,
      5,
    );
  });
  it("declares after-hit DS and optional Focus marks, source durations and explicit scope", () => {
    const f = fixture();
    f.scenario.shadow!.debuffs = "source-scenario";
    f.scenario.shadow!.focusedMarksFromShadow = true;
    f.scenario.shadow!.debuffScope = "all-physical";
    const input = inputOf(f);
    expect(input.targetDebuffs).toEqual([
      expect.objectContaining({
        id: "shadow:double-strafe-reduction",
        durationSeconds: 6,
        maxStacks: 1,
        finalPhysicalReductionPointsPerStack: 5.625,
        affectedCategories: ["normal", "skill", "bird", "wolf"],
      }),
      expect.objectContaining({
        id: "shadow:focused-marks",
        durationSeconds: 10,
        maxStacks: 5,
        physicalTakenPercentPerStack: 8,
      }),
    ]);
    f.scenario.shadow!.focusedMarksFromShadow = false;
    expect(inputOf(f).targetDebuffs).toHaveLength(1);
  });
  it("starts debuffs at zero and includes them only after the triggering hit", () => {
    const f = fixture();
    f.scenario.shadow!.focusedShot = false;
    f.scenario.shadow!.debuffs = "source-scenario";
    const node = f.catalog.mechanics!.shadowNodes.find(
      (n) => n.id === 15000219,
    )!;
    node.factorsByLevel["7"].find((v) => v.order === 1)!.value = 100;
    const withBuff = simulateCombat(inputOf(f));
    f.scenario.shadow!.debuffs = "excluded";
    const noBuff = simulateCombat(inputOf(f));
    const firstWith = withBuff.trace.find(
      (t) => t.type === "hit" && t.sourceId === "shadow:double-strafe",
    )!;
    const firstNo = noBuff.trace.find(
      (t) => t.type === "hit" && t.sourceId === "shadow:double-strafe",
    )!;
    expect(firstWith.time).toBe(0);
    expect(firstWith.damage).toBe(firstNo.damage);
    const laterWith = withBuff.trace.find(
      (t) => t.type === "hit" && t.sourceId === "normal" && t.time > 0,
    )!;
    const laterNo = noBuff.trace.find(
      (t) => t.type === "hit" && t.sourceId === "normal" && t.time > 0,
    )!;
    expect(laterWith.damage).toBeGreaterThan(laterNo.damage!);
    expect(withBuff.components.find((c) => c.id === "bird")!.damage).toBe(
      noBuff.components.find((c) => c.id === "bird")!.damage,
    );
  });
  it("recomputes skill hits through PAtk/element/final buckets without mutable across-run state", () => {
    const f = fixture(),
      input = inputOf(f);
    const a = simulateCombat(input),
      b = simulateCombat(input);
    expect(a).toEqual(b);
    const build = f.prepare().baseline;
    const modifiers = emptyCombatModifiers();
    const before = shadowSkillHit(
      build,
      f.catalog,
      f.scenario.target,
      { coefficient: 4, flat: 800 },
      "included",
      modifiers,
    );
    modifiers.atkPercent = 18;
    const after = shadowSkillHit(
      build,
      f.catalog,
      f.scenario.target,
      { coefficient: 4, flat: 800 },
      "included",
      modifiers,
    );
    expect(after).toBeGreaterThan(before);
    expect(build.stats.patk).toBe(1145015);
  });
  it("rejects conflicting/missing selected nodes, missing factors and implicit policies", () => {
    const f = fixture(),
      build = f.prepare().baseline;
    build.mechanics.shadowNodeLevels["15000217"] = 7;
    expect(() =>
      prepareCharacterCombatInput(build, f.catalog, f.scenario, {
        natureFriendlyChancePercent: 36,
      }),
    ).toThrow("เพียงทางเดียว");
    // A malformed raw scenario fails before any proc can be scheduled.
    f.scenario.shadow!.cooldownSeconds[0] = -1;
    expect(f.prepare).toThrow("สมมติฐาน Shadow");
    f.scenario.shadow!.cooldownSeconds[0] = 0;
    f.scenario.shadow!.criticalPolicy = "unknown" as "all-critical";
    expect(f.prepare).toThrow("สมมติฐาน Shadow");
    f.scenario.shadow!.criticalPolicy = "all-critical";
    f.catalog.skills.find((s) => s.id === 1500121)!.factorsByLevel["7"] = [];
    expect(f.prepare).toThrow("factor สกิล");
  });
});
