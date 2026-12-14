import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  characterCombatBuild,
  type CharacterCombatScenario,
} from "./character-combat";
import type { CharacterReview } from "./character-profile";
import type { Catalog, Target } from "./types";
import { calculate, critDamage } from "./damage";
import { combatLabInput } from "./combat-lab";
import { natureFriendlyPlayerObservation } from "./nature-friendly";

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
  const target = catalog.targets.find((t) => t.id === "Gloom Under Night:160")!;
  const scenario: CharacterCombatScenario = {
    target,
    attackElement: "Neutral",
    bossRule: true,
    targetCritReduction: 0,
    targetFinalDamageReduction: 0,
    attackRate: 3,
    effectiveCritChance: 100,
    targetKind: "MVP",
    animals: {
      falcon: true,
      warg: true,
      birdCanCrit: false,
      wargFollowing: true,
    },
  };
  return { profile, preset, catalog, scenario };
}

describe("source-bound real-character combat adapter", () => {
  it("anchors actual Large final stats without adding gear, cards, Enchant or passive stats twice", () => {
    const { profile, preset, catalog, scenario } = fixture();
    const before = JSON.stringify(profile),
      result = characterCombatBuild(profile, preset, catalog, scenario);
    expect(result.supported).toBe(true);
    if (!result.supported) throw Error(result.reasons.join(","));
    const { build, provenance } = result;
    expect(build.stats).toMatchObject({
      patk: 1145015,
      dex: 13027,
      int: 611,
      critRate: 100,
      attackRate: 3,
      physicalReduction: 0,
      finalDamageReduction: 0,
    });
    expect(build.stats.critDamage).toBe(
      preset.stats.find((s) => s.id === 22)!.value,
    );
    expect(build.statSources).toEqual({
      cards: "included",
      enchants: "included",
    });
    expect(build.cards).toEqual([]);
    expect(build.enchants).toEqual([]);
    expect(Object.values(build.gear).every((id) => id === 0)).toBe(true);
    expect(Object.values(build.delta).every((value) => value === 0)).toBe(true);
    expect(build.lab.effects).toEqual([]);
    expect(build.extraProcs).toEqual([]);
    expect(build.flash.enabled).toBe(false);
    expect(build.mechanics.applyPanelStats).toBe(false);
    const normal = critDamage(build, catalog, scenario.target);
    expect(normal.patk).toBeCloseTo(1145015, 8);
    expect(normal.dex).toBe(13027);
    expect(calculate(build, catalog).delta).toEqual(build.delta);
    expect(provenance.characterUid).toMatch(/^\d{19}$/); // exact large UID string kept
    expect(provenance.panelSource.sha256).toBe(
      "364828bad71e253e5f04012aa03eff509f528e00d9524af57500683e18d97389",
    );
    expect(provenance.panelSource.timestampUtc).toBe(preset.timestampUtc);
    expect(provenance.gear.length).toBe(preset.gear.length);
    expect(provenance.physicalSourceRehashed).toBe(false);
    expect(JSON.stringify(profile)).toBe(before);
    provenance.gear[0].refine = 999;
    build.stats.patk = 1;
    expect(JSON.stringify(profile)).toBe(before);
  });

  it("uses real learned / selected Shadow levels as explicitly provisional additive candidates", () => {
    const f = fixture(),
      result = characterCombatBuild(f.profile, f.preset, f.catalog, f.scenario);
    if (!result.supported) throw Error(result.reasons.join(","));
    expect(result.procCandidates).toEqual({
      basis: "client-tooltip-additive-scenario",
      falconChancePercent: 30,
      wargChancePercent: 20.75,
      natureFriendlyChancePercent: 36,
      natureFriendlyCooldownSeconds: 2.7,
      natureFriendlySelection: natureFriendlyPlayerObservation,
      measured: false,
      nativeCooldownVerified: false,
    });
    expect(result.build.skillLevels["1513002"]).toBe(10);
    expect(
      result.shadowCandidates.find((n) => n.additionId === 15000230),
    ).toMatchObject({
      level: 4,
      baseLevel: 3,
      extraLevelsFromCards: 1,
      runtimeReconciled: false,
    });
    const prepared = combatLabInput(result.build, f.catalog);
    expect(
      result.procCandidates.natureFriendlySelection.selectionWeights,
    ).toBeNull();
    expect(
      result.coverage.channels.find((c) => c.id === "nature-friendly")?.status,
    ).toBe("unresolved");
    expect(
      prepared.input.components?.some((c) => c.triggeredBy?.chooseOneReady),
    ).toBe(false);
    expect(prepared.input.attackRate).toBe(3);
    expect(
      prepared.input.components?.find((c) => c.id === "bird")?.triggeredBy
        ?.chancePercent,
    ).toBe(30);
    expect(
      prepared.input.components?.find((c) => c.id === "wolf")?.triggeredBy
        ?.chancePercent,
    ).toBe(20.75);
    expect(result.coverage.status).toBe("partial");
    expect(
      result.coverage.channels
        .filter((c) => c.status === "unresolved")
        .map((c) => c.id),
    ).toEqual([
      "nature-friendly",
      "wolf-fang",
      "ace-tamer",
      "shadow-procs",
      "timed-item-effects",
    ]);
  });

  it("recomputes nonlinear Falcon damage when a hypothetical build changes DEX", () => {
    const f = fixture(),
      result = characterCombatBuild(f.profile, f.preset, f.catalog, f.scenario);
    if (!result.supported) throw Error(result.reasons.join(","));
    const after = structuredClone(result.build);
    after.stats.dex *= 1.1;
    const bird = (build: typeof after) =>
      calculate(build, f.catalog).components.find((c) => c.id === "bird")!.hit;
    expect(bird(after) / bird(result.build)).toBeGreaterThan(1.15);
  });

  it("keeps the character's own damage reduction out of outgoing damage", () => {
    const f = fixture();
    const ownReduction = f.preset.stats.find((s) => s.id === 30);
    if (ownReduction) ownReduction.value = 999;
    const result = characterCombatBuild(f.profile, f.preset, f.catalog, {
      ...f.scenario,
      targetFinalDamageReduction: 12,
    });
    if (!result.supported) throw Error(result.reasons.join(","));
    expect(result.build.stats.finalDamageReduction).toBe(12);
    expect(result.build.stats.physicalReduction).toBe(0);
  });

  it.each([undefined, NaN, 0, -1, 101])(
    "rejects absent or invalid attacks/second instead of deriving panel ASPD: %s",
    (attackRate) => {
      const f = fixture();
      const result = characterCombatBuild(f.profile, f.preset, f.catalog, {
        ...f.scenario,
        attackRate,
      } as CharacterCombatScenario);
      expect(result.supported).toBe(false);
    },
  );

  it("requires an effective crit chance and never uses raw Final Crit as already-adjusted chance", () => {
    const f = fixture();
    const missing = { ...f.scenario } as Partial<CharacterCombatScenario>;
    delete missing.effectiveCritChance;
    expect(
      characterCombatBuild(
        f.profile,
        f.preset,
        f.catalog,
        missing as CharacterCombatScenario,
      ).supported,
    ).toBe(false);
    const result = characterCombatBuild(f.profile, f.preset, f.catalog, {
      ...f.scenario,
      effectiveCritChance: 70,
    });
    if (!result.supported) throw Error(result.reasons.join(","));
    expect(result.build.stats.critRate).toBe(70);
    expect(result.build.stats.nonCritHit).toBe(0);
    expect(
      result.coverage.channels.find((c) => c.id === "noncritical-unresolved")
        ?.status,
    ).toBe("unresolved");
  });

  it("does not transfer calibrated Large buckets to Medium / Small", () => {
    const f = fixture();
    for (const size of ["Medium", "Small"] as const) {
      const preset = f.profile.presets.find((p) => p.size === size)!;
      const result = characterCombatBuild(f.profile, preset, f.catalog, {
        ...f.scenario,
        target: { ...f.scenario.target, size },
      });
      expect(result.supported).toBe(false);
      if (!result.supported)
        expect(result.reasons.join()).toContain("ไม่ยืมค่าจาก Large");
    }
  });

  it("rejects a foreign UID and a modified preset passed as the real retained baseline", () => {
    const f = fixture(),
      changed = structuredClone(f.preset);
    changed.stats[0].value += 1;
    expect(
      characterCombatBuild(f.profile, changed, f.catalog, f.scenario).supported,
    ).toBe(false);
    f.preset.characterUid = "4611807847037527810";
    expect(
      characterCombatBuild(f.profile, f.preset, f.catalog, f.scenario)
        .supported,
    ).toBe(false);
  });

  it("rejects an unbound source SHA, source timestamp, or calibration source", () => {
    for (const change of ["sha", "timestamp", "calibration"] as const) {
      const f = fixture();
      if (change === "sha")
        f.preset.enchantAwakeningReview!.source.sha256 = "a".repeat(64);
      if (change === "timestamp")
        f.preset.enchantAwakeningReview!.source.timestampUtc =
          "2020-01-01T00:00:00Z";
      if (change === "calibration")
        f.preset.percentCalibration!.referenceSource.sha256 = "a".repeat(64);
      expect(
        characterCombatBuild(f.profile, f.preset, f.catalog, f.scenario)
          .supported,
      ).toBe(false);
    }
  });

  it("rejects a missing required panel stat instead of treating it as zero", () => {
    const f = fixture();
    f.preset.stats = f.preset.stats.filter((s) => s.id !== 146);
    const result = characterCombatBuild(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
    );
    expect(result.supported).toBe(false);
    if (!result.supported) expect(result.reasons.join()).toContain("146");
  });

  it("rejects a missing relevant factor rather than silently scoring a zero-contribution pet", () => {
    const f = fixture();
    f.catalog.skills.find((s) => s.id === 1513002)!.factorsByLevel["10"] = [];
    const result = characterCombatBuild(
      f.profile,
      f.preset,
      f.catalog,
      f.scenario,
    );
    expect(result.supported).toBe(false);
    if (!result.supported) expect(result.reasons.join()).toContain("factor");
  });

  it("keeps Prowling Wolf unavailable while mounted and rejects an absent explicit animal flag", () => {
    const f = fixture();
    expect(
      characterCombatBuild(f.profile, f.preset, f.catalog, {
        ...f.scenario,
        animals: { ...f.scenario.animals, wargFollowing: false },
      }).supported,
    ).toBe(false);
    const scenario = structuredClone(f.scenario);
    delete (scenario.animals as Partial<typeof scenario.animals>).birdCanCrit;
    expect(
      characterCombatBuild(f.profile, f.preset, f.catalog, scenario).supported,
    ).toBe(false);
  });
});
