import { describe, expect, it } from "vitest";
import {
  TargetDebuffClock,
  type TargetDebuffDefinition,
} from "./target-debuffs";
import {
  simulateCombat,
  type CombatSimulationInput,
} from "./combat-simulation";

const mark = (
  patch: Partial<TargetDebuffDefinition> = {},
): TargetDebuffDefinition => ({
  id: "marks",
  triggerSourceIds: ["normal"],
  affectedCategories: ["normal"],
  durationSeconds: 10,
  maxStacks: 3,
  expiry: "refresh-all",
  physicalTakenPercentPerStack: 20,
  ...patch,
});
const fixture = (
  targetDebuffs: TargetDebuffDefinition[],
): CombatSimulationInput => ({
  duration: 5,
  seed: 7,
  attackRate: 1,
  criticalChance: 100,
  normal: { nonCriticalHit: 0, criticalHit: 100, element: "Neutral" },
  target: { kind: "MVP", element: "Neutral" },
  baseline: {
    critDamageMultiplier: 2,
    atkMultiplier: 1,
    elementEnhancePercent: 0,
    finalDamageBonusPercent: 0,
  },
  targetDebuffs,
  effects: [],
});
const damage = (input: CombatSimulationInput, id = "normal") =>
  simulateCombat(input)
    .trace.filter((t) => t.type === "hit" && t.sourceId === id)
    .map((t) => Math.round(t.damage!));

describe("declared target debuffs on the packet timeline", () => {
  it("starts empty, gains after hit, caps and affects only declared categories", () => {
    const input = fixture([mark()]);
    input.components = [
      {
        id: "bird",
        label: "bird",
        category: "bird",
        hit: 100,
        element: "Neutral",
        rate: 1,
      },
    ];
    const before = JSON.stringify(input),
      result = simulateCombat(input);
    expect(damage(input)).toEqual([100, 120, 140, 160, 160]);
    expect(damage(input, "bird")).toEqual([100, 100, 100, 100, 100]);
    expect(result.targetDebuffs).toEqual([
      { id: "marks", endStacks: 3, peakStacks: 3, gained: 5 },
    ]);
    expect(JSON.stringify(input)).toBe(before);
  });
  it("expires at the exact boundary before the next hit and does not add synthetic packets", () => {
    const input = fixture([
      mark({ triggerSourceIds: ["skill"], durationSeconds: 1.5 }),
    ]);
    input.components = [
      {
        id: "skill",
        label: "skill",
        category: "skill",
        hit: 10,
        element: "Neutral",
        rate: 0,
        times: [0.5],
      },
    ];
    expect(damage(input)).toEqual([100, 120, 100, 100, 100]);
    expect(
      simulateCombat(input).components.reduce((s, c) => s + c.hits, 0),
    ).toBe(6);
  });
  it("separates shared refresh from per-stack expiry, replacing the earliest stack at cap", () => {
    const all = new TargetDebuffClock(
      [mark({ durationSeconds: 2, maxStacks: 2 })],
      new Set(["normal"]),
    );
    const separate = new TargetDebuffClock(
      [mark({ durationSeconds: 2, maxStacks: 2, expiry: "individual" })],
      new Set(["normal"]),
    );
    for (const clock of [all, separate]) {
      clock.afterHit(0, "normal");
      clock.afterHit(1, "normal");
    }
    expect(all.snapshot(2, "normal").physicalTakenMultiplier).toBe(1.4);
    expect(separate.snapshot(2, "normal").physicalTakenMultiplier).toBe(1.2);
    for (const clock of [all, separate]) {
      clock.afterHit(2, "normal");
      clock.afterHit(2.5, "normal");
    }
    expect(all.snapshot(4, "normal").physicalTakenMultiplier).toBe(1.4);
    expect(separate.snapshot(4, "normal").physicalTakenMultiplier).toBe(1.2);
  });
  it("passes reduction points to the exact resolver and applies taken-percent exactly once", () => {
    const input = fixture([
      mark({ finalPhysicalReductionPointsPerStack: 50, maxStacks: 1 }),
    ]);
    input.resolveHit = (event) =>
      event.baseHit *
      (1 + (event.targetDebuffs?.finalPhysicalReductionPoints ?? 0) / 100);
    expect(damage(input)).toEqual([100, 180, 180, 180, 180]);
  });
  it("rejects reduction debuffs without a resolver instead of using an unrelated damage bucket", () => {
    expect(() =>
      simulateCombat(
        fixture([mark({ finalPhysicalReductionPointsPerStack: 5 })]),
      ),
    ).toThrow(/exact hit resolver/);
  });
  it("gains from generated skill damage once without triggering a recursive skill", () => {
    const input = fixture([
      mark({ triggerSourceIds: ["shadow"], maxStacks: 1 }),
    ]);
    input.components = [
      {
        id: "shadow",
        label: "shadow",
        category: "skill",
        hit: 50,
        element: "Neutral",
        rate: 0,
        canTriggerEffects: false,
        triggeredBy: {
          categories: ["normal"],
          sourceIds: ["normal"],
          chancePercent: 100,
        },
      },
    ];
    const result = simulateCombat(input);
    expect(result.components.find((c) => c.id === "shadow")!.hits).toBe(5);
    expect(result.targetDebuffs![0].gained).toBe(5);
    expect(damage(input)).toEqual([100, 120, 120, 120, 120]);
  });
  it("combines only the explicitly declared additive taken-percent definitions", () => {
    const input = fixture([
      mark({ maxStacks: 1 }),
      mark({ id: "other", maxStacks: 1, physicalTakenPercentPerStack: 30 }),
    ]);
    expect(damage(input)).toEqual([100, 150, 150, 150, 150]);
  });
  it("rejects unknown sources, duplicate IDs, malformed categories and unbounded stack definitions", () => {
    for (const patch of [
      { triggerSourceIds: ["missing"] },
      { maxStacks: 1.5 },
      { durationSeconds: 0 },
      { physicalTakenPercentPerStack: NaN },
      { physicalTakenPercentPerStack: 0 },
      { affectedCategories: [] },
    ])
      expect(() => simulateCombat(fixture([mark(patch)]))).toThrow(
        /target debuff/,
      );
    expect(() => simulateCombat(fixture([mark(), mark()]))).toThrow(
      /target debuff/,
    );
    expect(() =>
      simulateCombat(
        fixture([mark({ affectedCategories: ["wrong" as "normal"] })]),
      ),
    ).toThrow(/target debuff/);
  });
});
