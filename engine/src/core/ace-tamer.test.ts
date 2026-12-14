import { describe, expect, it } from "vitest";
import { AceTamerClock, type AceTamerScenario } from "./ace-tamer";
import {
  simulateCombat,
  type CombatSimulationInput,
  type ScheduledComponent,
} from "./combat-simulation";

const aceScenario = (
  patch: Partial<AceTamerScenario> = {},
): AceTamerScenario => ({
  bonusPercentPerStack: 10,
  maxStacks: 3,
  durationSeconds: 7,
  expiry: "refresh-all",
  gainTiming: "after-hit",
  consumedHitBonus: "snapshot",
  consumedHitGain: "once",
  ...patch,
});
const component = (
  id: string,
  patch: Partial<ScheduledComponent> = {},
): ScheduledComponent => ({
  id,
  label: id,
  category: "bird",
  hit: 100,
  rate: 0,
  element: "Neutral",
  ...patch,
});
const input = (
  components: ScheduledComponent[],
  scenario = aceScenario(),
): CombatSimulationInput => ({
  duration: 4,
  seed: 42,
  attackRate: 1,
  criticalChance: 0,
  normal: { nonCriticalHit: 100, criticalHit: 200, element: "Neutral" },
  target: { kind: "MVP", element: "Neutral" },
  baseline: {
    critDamageMultiplier: 2,
    atkMultiplier: 1,
    elementEnhancePercent: 0,
    finalDamageBonusPercent: 0,
  },
  components,
  effects: [],
  aceTamer: scenario,
});
const consuming = (patch: Partial<AceTamerScenario> = {}) =>
  input(
    [
      component("beast", { times: [0, 0.5], ace: { gainStack: true } }),
      component("activation", { category: "skill", times: [1] }),
      component("boomerang", {
        ace: { gainStack: true, consumeAll: { hitSpacingSeconds: 0.25 } },
      }),
      component("nature", {
        hit: 0,
        triggeredBy: {
          categories: ["skill"],
          sourceIds: ["activation"],
          chancePercent: 100,
          chooseOneReady: {
            allUnavailable: "skip",
            candidates: [
              { componentId: "boomerang", weight: 1, cooldownSeconds: 3 },
            ],
          },
        },
      }),
    ],
    aceScenario(patch),
  );

describe("explicit Ace clock and beast packets", () => {
  it("starts empty, caps stacks and separates refresh-all from individual expiry", () => {
    const all = new AceTamerClock(aceScenario({ durationSeconds: 2 }));
    const individual = new AceTamerClock(
      aceScenario({ durationSeconds: 2, expiry: "individual" }),
    );
    for (const clock of [all, individual]) {
      expect(clock.stacks(0)).toBe(0);
      clock.gain(0);
      clock.gain(1);
    }
    expect(all.stacks(2)).toBe(2);
    expect(individual.stacks(2)).toBe(1);
    expect(all.stacks(3)).toBe(0);
    for (let i = 0; i < 10; i++) all.gain(4);
    expect(all.stacks(4)).toBe(3);
    expect(all.peakStacks).toBe(3);
    expect(all.consume(4)).toEqual({ stacks: 3, multiplier: 1.3 });
    expect(all.stacks(4)).toBe(0);
  });
  it("applies Ace only to declared beast packets and respects before/after damage gain", () => {
    const packets = [component("bird", { rate: 1, ace: { gainStack: true } })];
    const after = simulateCombat(input(packets));
    const before = simulateCombat(
      input(packets, aceScenario({ gainTiming: "before-hit" })),
    );
    expect(
      after.trace
        .filter((e) => e.sourceId === "bird")
        .map((e) => Math.round(e.damage!)),
    ).toEqual([100, 110, 120, 130]);
    expect(
      before.trace
        .filter((e) => e.sourceId === "bird")
        .map((e) => Math.round(e.damage!)),
    ).toEqual([110, 120, 130, 130]);
    expect(after.components.find((c) => c.id === "normal")?.damage).toBe(400);
    expect(before.components.find((c) => c.id === "normal")?.damage).toBe(400);
  });
  it("consumes a snapshot and emits one timed hit per stack rather than adding an unchanged full attack", () => {
    const original = consuming(),
      saved = JSON.stringify(original);
    const result = simulateCombat(original);
    const hits = result.trace.filter((e) => e.sourceId === "boomerang");
    expect(hits.map((e) => e.time)).toEqual([1, 1.25]);
    expect(hits.map((e) => Math.round(e.damage!))).toEqual([120, 120]);
    expect(result.aceTamer).toMatchObject({
      peakStacks: 2,
      consumed: 2,
      gained: 3,
      endStacks: 1,
    });
    expect(JSON.stringify(original)).toBe(saved);
  });
  it.each(["none", "once", "per-hit"] as const)(
    "honors the declared consumed-hit gain policy %s",
    (mode) => {
      const result = simulateCombat(consuming({ consumedHitGain: mode }));
      expect(result.aceTamer?.endStacks).toBe(
        { none: 0, once: 1, "per-hit": 2 }[mode],
      );
    },
  );
  it("distinguishes live post-consumption bonus from a retained pre-consumption snapshot", () => {
    const result = simulateCombat(
      consuming({ consumedHitBonus: "live", consumedHitGain: "per-hit" }),
    );
    expect(
      result.trace
        .filter((e) => e.sourceId === "boomerang")
        .map((e) => Math.round(e.damage!)),
    ).toEqual([100, 110]);
  });
  it("does not select a consuming skill with zero Ace while another ready child remains available", () => {
    const example = consuming();
    example.components = example.components!.filter((c) => c.id !== "beast");
    example.components.push(component("blitz"));
    example.components
      .find((c) => c.id === "nature")!
      .triggeredBy!.chooseOneReady!.candidates.push({
        componentId: "blitz",
        weight: 1,
        cooldownSeconds: 3,
      });
    const result = simulateCombat(example);
    expect(result.components.find((c) => c.id === "boomerang")?.hits).toBe(0);
    expect(result.components.find((c) => c.id === "blitz")?.hits).toBe(1);
  });
  it("rejects missing Ace configuration, normal-arrow ownership and invalid clock parameters", () => {
    const example = input([
      component("bird", { rate: 1, ace: { gainStack: true } }),
    ]);
    delete example.aceTamer;
    expect(() => simulateCombat(example)).toThrow(/Ace/);
    example.aceTamer = aceScenario();
    example.components![0].category = "normal";
    expect(() => simulateCombat(example)).toThrow(/beast component/);
    for (const patch of [
      { maxStacks: 0 },
      { maxStacks: 2.5 },
      { durationSeconds: 0 },
      { bonusPercentPerStack: NaN },
    ])
      expect(() => new AceTamerClock(aceScenario(patch))).toThrow(/Invalid/);
  });
});
