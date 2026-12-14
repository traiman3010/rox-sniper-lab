import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  characterComparisonRequest,
  compareCharacterStatChanges,
} from "./character-combat-comparison";
import { emptyCharacterStatChanges } from "./character-stat-delta";
import type { CharacterReview } from "./character-profile";
import type { Catalog, Target } from "./types";
import type { CharacterCombatScenario } from "./character-combat";
const data = (name: string) =>
  JSON.parse(readFileSync(name === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${name}.json`, "utf8"));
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
function fixture() {
  const profile = data("local-character") as CharacterReview,
    preset = profile.presets.find((p) => p.size === "Large")!;
  const scenario: CharacterCombatScenario = {
    target: catalog.targets.find((t) => t.id === "Gloom Under Night:160")!,
    attackElement: "Neutral",
    bossRule: true,
    attackRate: 2,
    effectiveCritChance: 100,
    targetCritReduction: 0,
    targetFinalDamageReduction: 0,
    targetKind: "MVP",
    animals: {
      falcon: true,
      warg: true,
      birdCanCrit: false,
      wargFollowing: true,
    },
    seed: 7,
  };
  return { profile, preset, scenario };
}
describe("source-panel paired60s comparison", () => {
  it("holds actual UID/snapshot and final baseline once; equal changes give exact0%", async () => {
    const { profile, preset, scenario } = fixture(),
      original = structuredClone(profile);
    const output = await compareCharacterStatChanges(
      profile,
      preset,
      catalog,
      scenario,
      emptyCharacterStatChanges(),
      3,
    );
    expect(output.result.duration).toBe(60);
    expect(output.result.total?.dps.diffPercent).toBe(0);
    expect(output.result.total?.dps.candidateIndex).toBe(100);
    expect(output.baseline.stats.patk).toBe(1145015);
    expect(output.baseline.stats.dex).toBe(13027);
    expect(output.provenance.characterUid).toBe(profile.characterUid);
    expect(output.provenance.panelSource.sha256).toBe(
      preset.percentCalibration!.referenceSource.sha256,
    );
    expect(output.baseline.cards).toEqual([]);
    expect(output.baseline.enchants).toEqual([]);
    expect(output.result.coverage.status).toBe("partial");
    expect(output.result.coverage.issues.join(" ")).toContain(
      "nature-friendly",
    );
    expect(profile).toEqual(original);
  });
  it("recalculates nonlinear bird, calibrated PAtk and critical damage as separate channels", async () => {
    const { profile, preset, scenario } = fixture();
    const changes = {
      ...emptyCharacterStatChanges(),
      flatDex: 105,
      critDamagePoints: 42,
    };
    const output = await compareCharacterStatChanges(
      profile,
      preset,
      catalog,
      scenario,
      changes,
      3,
    );
    expect(output.candidate.stats.dex).toBeGreaterThan(13027);
    expect(output.candidate.stats.patk).toBeGreaterThan(1145015);
    expect(
      output.result.components.find((c) => c.id === "bird")?.dps.diffPercent,
    ).toBeGreaterThan(0);
    expect(
      output.result.components.find((c) => c.id === "wolf")?.dps.diffPercent,
    ).toBeGreaterThan(0);
    expect(output.result.total?.dps.diffPercent).toBeGreaterThan(0);
    const request = characterComparisonRequest(
      profile,
      preset,
      catalog,
      scenario,
      changes,
      3,
    ).request;
    expect(request.context.characterUid.startsWith("hypothetical")).toBe(false);
    expect(
      request.context.channels.find((c) => c.id === "timed-item-effects"),
    ).toBeDefined();
  });
  it("preserves unknown noncritical contribution and rejects portable measured-hit inference", () => {
    const { profile, preset, scenario } = fixture();
    scenario.effectiveCritChance = 50;
    const request = characterComparisonRequest(
      profile,
      preset,
      catalog,
      scenario,
      emptyCharacterStatChanges(),
    ).request;
    expect(
      request.baseline.evidence.channels.find(
        (c) => c.id === "noncritical-unresolved",
      )?.status,
    ).toBe("unresolved");
    scenario.nonCriticalHit = 100;
    expect(() =>
      characterComparisonRequest(profile, preset, catalog, scenario, {
        ...emptyCharacterStatChanges(),
        flatDex: 105,
      }),
    ).toThrow("ฮิตไม่คริ");
  });
  it("fails without a cadence or matching source instead of substituting calculator data", () => {
    const { profile, preset, scenario } = fixture();
    scenario.attackRate = 0;
    expect(() =>
      characterComparisonRequest(
        profile,
        preset,
        catalog,
        scenario,
        emptyCharacterStatChanges(),
      ),
    ).toThrow("ความถี่");
    scenario.attackRate = 2;
    preset.enchantAwakeningReview!.source.sha256 = "0".repeat(64);
    expect(() =>
      characterComparisonRequest(
        profile,
        preset,
        catalog,
        scenario,
        emptyCharacterStatChanges(),
      ),
    ).toThrow("SHA256");
  });
});
