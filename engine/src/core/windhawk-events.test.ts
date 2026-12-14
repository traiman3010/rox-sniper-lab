import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  defaultWindhawkEventScenario,
  NATURE_CHILDREN,
  rawWindhawkBirdHit,
} from "./windhawk-events";
import {
  characterComparisonRequest,
  compareCharacterStatChanges,
} from "./character-combat-comparison";
import { emptyCharacterStatChanges } from "./character-stat-delta";
import { simulateCombat } from "./combat-simulation";
import type { CharacterReview } from "./character-profile";
import type { CharacterCombatScenario } from "./character-combat";
import type { Catalog, Target } from "./types";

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
    windhawk: defaultWindhawkEventScenario(),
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
const rows = (result: ReturnType<typeof simulateCombat>) =>
  new Map(result.components.map((c) => [c.id, c]));

describe("source-bound Nature/Ace/Shadow event scenarios", () => {
  it("adds learned bird children, consumes Ace and retains source panels/ownership unchanged", () => {
    const f = fixture(),
      source = JSON.stringify(f.profile),
      prepared = f.prepare();
    const result = simulateCombat(
      prepared.request.baseline.input as Parameters<typeof simulateCombat>[0],
    );
    const components = rows(result);
    for (const child of NATURE_CHILDREN)
      expect(components.get(child.id)!.hits).toBeGreaterThan(0);
    expect(components.get("nature-friendly")!.hits).toBe(0);
    expect(result.aceTamer!.consumed).toBeGreaterThan(0);
    expect(result.aceTamer!.peakStacks).toBeLessThanOrEqual(6);
    expect(prepared.request.baseline.input.aceTamer).toMatchObject({
      maxStacks: 6,
      durationSeconds: 7,
      bonusPercentPerStack: 7.6,
    });
    expect(prepared.request.context.scenarioKey.length).toBeLessThan(1025);
    expect(prepared.baseline.stats.patk).toBe(1145015);
    expect(JSON.stringify(f.profile)).toBe(source);
    expect(f.profile.ownedRunes).toHaveLength(f.profile.inventoryCounts.divinity);
  });
  it("keeps unchanged scenarios exactly0% while retaining explicit partial coverage", async () => {
    const f = fixture();
    const out = await compareCharacterStatChanges(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
      emptyCharacterStatChanges(),
      3,
    );
    expect(out.result.total?.dps.diffPercent).toBe(0);
    expect(out.result.total?.dps.candidateIndex).toBe(100);
    expect(out.result.coverage.status).toBe("partial");
    expect(
      out.result.components.find((c) => c.id === "nature:boomerang")!.meanHits
        .baseline,
    ).toBeGreaterThan(0);
  });
  it("does not change normal-arrow damage or legacy parent RNG when enabling the beast state", () => {
    const f = fixture();
    const enabled = rows(
      simulateCombat(
        f.prepare().request.baseline.input as Parameters<
          typeof simulateCombat
        >[0],
      ),
    );
    delete f.scenario.windhawk;
    const disabled = rows(
      simulateCombat(
        f.prepare().request.baseline.input as Parameters<
          typeof simulateCombat
        >[0],
      ),
    );
    expect(enabled.get("normal")!.damage).toBe(disabled.get("normal")!.damage);
    expect(enabled.get("bird")!.hits).toBe(disabled.get("bird")!.hits);
    expect(enabled.get("wolf")!.hits).toBe(disabled.get("wolf")!.hits);
    expect(enabled.get("bird")!.damage).toBeGreaterThan(
      disabled.get("bird")!.damage,
    );
  });
  it("applies selected Shadow104% only to Falconry, not every Nature child", () => {
    const f = fixture();
    const a = rows(
      simulateCombat(
        f.prepare().request.baseline.input as Parameters<
          typeof simulateCombat
        >[0],
      ),
    );
    f.scenario.windhawk!.shadowFalcon = false;
    const b = rows(
      simulateCombat(
        f.prepare().request.baseline.input as Parameters<
          typeof simulateCombat
        >[0],
      ),
    );
    expect(a.get("bird")!.damage / b.get("bird")!.damage).toBeCloseTo(2.04, 10);
    for (const child of NATURE_CHILDREN)
      expect(a.get(child.id)!.damage).toBe(b.get(child.id)!.damage);
  });
  it("recalculates nonlinear Nature hits for DEX changes and keeps P.ATK% off the bird basis", async () => {
    const f = fixture();
    const dex = await compareCharacterStatChanges(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
      { ...emptyCharacterStatChanges(), flatDex: 105 },
      3,
    );
    for (const child of NATURE_CHILDREN)
      expect(
        dex.result.components.find((c) => c.id === child.id)!.dps.diffPercent,
      ).toBeGreaterThan(0);
    const atk = await compareCharacterStatChanges(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
      { ...emptyCharacterStatChanges(), atkPercentPoints: 20 },
      3,
    );
    for (const child of NATURE_CHILDREN)
      expect(
        atk.result.components.find((c) => c.id === child.id)!.dps.diffPercent,
      ).toBe(0);
    expect(
      atk.result.components.find((c) => c.id === "wolf")!.dps.diffPercent,
    ).toBeGreaterThan(0);
  });
  it("uses one per-hit critical roll for Nature when the explicit bird-crit assumption is enabled", async () => {
    const f = fixture();
    f.scenario.animals.birdCanCrit = true;
    const out = await compareCharacterStatChanges(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
      { ...emptyCharacterStatChanges(), critDamagePoints: 42 },
      3,
    );
    for (const child of NATURE_CHILDREN)
      expect(
        out.result.components.find((c) => c.id === child.id)!.dps.diffPercent,
      ).toBeGreaterThan(0);
    expect(
      out.result.components.find((c) => c.id === "wolf")!.dps.diffPercent,
    ).toBe(0);
  });
  it("keeps Nature Neutral when arrows use another element and never transfers that enhancement to arrows", async () => {
    const f = fixture();
    f.scenario.attackElement = "Holy";
    f.scenario.target = f.catalog.targets.find((t) => t.id === "Phreeoni:160")!;
    const out = await compareCharacterStatChanges(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
      { ...emptyCharacterStatChanges(), neutralEnhancePoints: 23 },
      3,
    );
    expect(
      out.result.components.find((c) => c.id === "normal")!.dps.diffPercent,
    ).toBe(0);
    for (const id of ["bird", "wolf", ...NATURE_CHILDREN.map((c) => c.id)])
      expect(
        out.result.components.find((c) => c.id === id)!.dps.diffPercent,
      ).toBeCloseTo((23 / (100 + 516.0006523132324)) * 100, 9);
  });

  it("resolves learned and Hawk replacement levels exactly, never missing child factors as zero", () => {
    const f = fixture(),
      prepared = f.prepare();
    const falcon = rawWindhawkBirdHit(prepared.baseline, f.catalog, 1510122);
    expect(
      rawWindhawkBirdHit(prepared.baseline, f.catalog, 1510123) / falcon,
    ).toBeCloseTo(6);
    expect(
      rawWindhawkBirdHit(prepared.baseline, f.catalog, 1511121) / falcon,
    ).toBeCloseTo(12);
    const skill = f.catalog.skills.find((s) => s.id === 1513002)!;
    skill.factorsByLevel["10"] = skill.factorsByLevel["10"].filter(
      (v) => v.FactorOrder !== 4,
    );
    expect(() => f.prepare()).toThrow(/factor/);
  });
  it("requires explicit valid choice parameters and Ace state for consuming Nature Boomerang", () => {
    const f = fixture();
    f.scenario.windhawk!.ace = false;
    expect(() => f.prepare()).toThrow(/Ace/);
    f.scenario.windhawk!.ace = true;
    f.scenario.windhawk!.natureWeights[0] = 0;
    expect(() => f.prepare()).toThrow(/น้ำหนัก/);
  });
});
