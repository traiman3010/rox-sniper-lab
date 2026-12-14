import { describe, expect, it } from "vitest";
import {
  simulateCombat,
  type CombatSimulationInput,
  type ScheduledComponent,
} from "./combat-simulation";

// These weights and seconds are test scenarios, not claimed game parameters.
const output = (id: string): ScheduledComponent => ({
  id,
  label: id,
  category: "bird",
  hit: 10,
  rate: 0,
  element: "Neutral",
});
function fixture(cooldowns = [3, 3, 3], chancePercent = 100) {
  const parent: ScheduledComponent = {
    ...output("falcon"),
    triggeredBy: { categories: ["normal"], chancePercent: 0 },
  };
  const children = [output("blitz"), output("assault"), output("boomerang")];
  const control: ScheduledComponent = {
    ...output("nature"),
    hit: 0,
    triggeredBy: {
      categories: ["normal"],
      chancePercent,
      afterFailureOf: "falcon",
      chooseOneReady: {
        candidates: children.map((c, index) => ({
          componentId: c.id,
          weight: 1,
          cooldownSeconds: cooldowns[index],
        })),
        allUnavailable: "skip",
      },
    },
  };
  const input: CombatSimulationInput = {
    duration: 9,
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
    components: [parent, control, ...children],
    effects: [],
    traceLimit: 10_000,
  };
  return { input, parent, control, children };
}
const childHits = (input: CombatSimulationInput) =>
  simulateCombat(input).trace.filter(
    (e) =>
      e.type === "hit" &&
      ["blitz", "assault", "boomerang"].includes(e.sourceId),
  );

describe("one ready choice after a failed parent", () => {
  it("emits one skill, skips its own cooldown next time, and never locks the other two", () => {
    const { input } = fixture();
    const original = JSON.stringify(input);
    const hits = childHits(input);
    expect(hits.map((e) => e.time)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    for (const start of [0, 3, 6])
      expect(
        new Set(hits.slice(start, start + 3).map((e) => e.sourceId)).size,
      ).toBe(3);
    for (const id of ["blitz", "assault", "boomerang"]) {
      const times = hits.filter((e) => e.sourceId === id).map((e) => e.time);
      expect(times).toHaveLength(3);
      expect(times[1] - times[0]).toBe(3);
      expect(times[2] - times[1]).toBe(3);
    }
    const result = simulateCombat(input);
    expect(result.components.find((c) => c.id === "nature")?.hits).toBe(0);
    expect(
      result.trace.some((e) => e.type === "hit" && e.sourceId === "nature"),
    ).toBe(false);
    expect(JSON.stringify(input)).toBe(original);
  });

  it("honors the declared all-unavailable skip policy and reopens each skill separately", () => {
    const { input } = fixture([10, 10, 10]);
    input.duration = 13;
    const hits = childHits(input);
    expect(hits.map((e) => e.time)).toEqual([0, 1, 2, 10, 11, 12]);
    expect(hits.slice(3).map((e) => e.sourceId)).toEqual(
      hits.slice(0, 3).map((e) => e.sourceId),
    );
  });

  it("supports different cooldowns and excludes unavailable choices before weighted selection", () => {
    const { input, control } = fixture([2, 4, 6]);
    input.duration = 30;
    control.triggeredBy!.chooseOneReady!.candidates[0].weight = 9;
    const hits = childHits(input),
      nextReady = new Map<string, number>();
    for (let time = 0; time < 30; time++) {
      const atTime = hits.filter((e) => e.time === time);
      const candidates = control.triggeredBy!.chooseOneReady!.candidates;
      const ready = candidates.filter(
        (c) => (nextReady.get(c.componentId) ?? 0) <= time,
      );
      expect(atTime.length).toBe(ready.length ? 1 : 0);
      if (atTime[0]) {
        const selected = ready.find(
          (c) => c.componentId === atTime[0].sourceId,
        )!;
        expect(selected).toBeDefined();
        nextReady.set(selected.componentId, time + selected.cooldownSeconds);
      }
    }
  });

  it("suppresses Nature on parent success or a failed Nature roll", () => {
    const a = fixture();
    a.parent.triggeredBy!.chancePercent = 100;
    expect(childHits(a.input)).toEqual([]);
    expect(childHits(fixture([0, 0, 0], 0).input)).toEqual([]);
  });

  it("rolls the Nature gate once, not independently once for each child", () => {
    const { input, control } = fixture([0, 0, 0], 37);
    input.duration = 200;
    const baseline = structuredClone(input);
    delete baseline.components![1].triggeredBy!.chooseOneReady;
    baseline.components![1].hit = 10;
    const expected = simulateCombat(baseline)
      .trace.filter((e) => e.type === "hit" && e.sourceId === control.id)
      .map((e) => e.time);
    expect(childHits(input).map((e) => e.time)).toEqual(expected);
  });

  it("uses explicit unequal weights rather than assuming equal child probabilities", () => {
    const { input, control } = fixture([0, 0, 0]);
    input.duration = 1000;
    control.triggeredBy!.chooseOneReady!.candidates.splice(2, 1);
    control.triggeredBy!.chooseOneReady!.candidates[0].weight = 9;
    const hits = childHits(input);
    expect(hits).toHaveLength(1000);
    const fraction =
      hits.filter((e) => e.sourceId === "blitz").length / hits.length;
    expect(fraction).toBeGreaterThan(0.85);
    expect(fraction).toBeLessThan(0.95);
    expect(hits.some((e) => e.sourceId === "boomerang")).toBe(false);
  });

  it("retains candidate crit packets once and never recursively rolls generated skill output", () => {
    const { input, control, children } = fixture([0, 0, 0]);
    control.triggeredBy!.categories = ["normal", "skill"];
    for (const c of children) {
      c.category = "skill";
      c.criticalHit = 30;
      c.critChance = 100;
    }
    const result = simulateCombat(input),
      hits = childHits(input);
    expect(hits).toHaveLength(9);
    expect(hits.every((e) => e.critical && e.damage === 30)).toBe(true);
    expect(
      result.components
        .filter((c) => children.some((x) => c.id === x.id))
        .reduce((sum, c) => sum + c.damage, 0),
    ).toBe(270);
  });

  it("selects separately for simultaneous original normal and Precision packets", () => {
    const { input, parent, control } = fixture();
    parent.triggeredBy!.categories = ["normal", "skill"];
    control.triggeredBy!.categories = ["normal", "skill"];
    input.components!.push({
      ...output("precision"),
      category: "skill",
      rate: 1,
    });
    const hits = childHits(input);
    expect(hits.filter((e) => e.time === 0)).toHaveLength(2);
    expect(
      new Set(hits.filter((e) => e.time === 0).map((e) => e.sourceId)).size,
    ).toBe(2);
    expect(hits.filter((e) => e.time === 1)).toHaveLength(1);
    expect(hits.filter((e) => e.time === 2)).toHaveLength(0);
  });

  it("is reproducible after candidate/controller reordering and does not alter unrelated RNG", () => {
    const { input, control } = fixture([1.7, 2.3, 3.1], 71);
    input.duration = 30;
    input.components!.push({
      ...output("other"),
      triggeredBy: { categories: ["normal"], chancePercent: 37 },
    });
    const first = simulateCombat(input);
    control.triggeredBy!.chooseOneReady!.candidates.reverse();
    input.components = [
      input.components![4],
      input.components![2],
      control,
      input.components![0],
      input.components![3],
      input.components![5],
    ];
    const second = simulateCombat(input);
    for (const id of [
      "normal",
      "falcon",
      "blitz",
      "assault",
      "boomerang",
      "other",
    ])
      expect(
        second.trace
          .filter((e) => e.type === "hit" && e.sourceId === id)
          .map((e) => [e.time, e.damage]),
      ).toEqual(
        first.trace
          .filter((e) => e.type === "hit" && e.sourceId === id)
          .map((e) => [e.time, e.damage]),
      );
  });

  it.each([0, -1, NaN, Infinity])(
    "rejects invalid explicit weight %s",
    (weight) => {
      const { input, control } = fixture();
      control.triggeredBy!.chooseOneReady!.candidates[0].weight = weight;
      expect(() => simulateCombat(input)).toThrow(/weight/);
    },
  );

  it("rejects missing/duplicate/shared/scheduled choices and implicit shared cooldowns", () => {
    for (const malformed of [null, false, 0, "ready"]) {
      const example = fixture();
      Object.assign(example.control.triggeredBy!, {
        chooseOneReady: malformed,
      });
      expect(() => simulateCombat(example.input)).toThrow(/chooseOneReady/);
    }
    const missing = fixture();
    missing.control.triggeredBy!.chooseOneReady!.candidates[0].componentId =
      "missing";
    expect(() => simulateCombat(missing.input)).toThrow(/choice candidate/);
    const duplicate = fixture();
    duplicate.control.triggeredBy!.chooseOneReady!.candidates[1].componentId =
      "blitz";
    expect(() => simulateCombat(duplicate.input)).toThrow(/choice candidate/);
    const scheduled = fixture();
    scheduled.children[0].rate = 1;
    expect(() => simulateCombat(scheduled.input)).toThrow(/choice candidate/);
    const shared = fixture();
    shared.input.components!.push({
      ...structuredClone(shared.control),
      id: "second-pool",
    });
    expect(() => simulateCombat(shared.input)).toThrow(
      /owned by one controller/,
    );
    const globalCooldown = fixture();
    globalCooldown.control.triggeredBy!.cooldownSeconds = 3;
    expect(() => simulateCombat(globalCooldown.input)).toThrow(
      /no shared cooldown/,
    );
    const implicit = fixture();
    delete (implicit.control.triggeredBy!.chooseOneReady as Partial<
      NonNullable<ScheduledComponent["triggeredBy"]>["chooseOneReady"]
    >)!.allUnavailable;
    expect(() => simulateCombat(implicit.input)).toThrow(/skip policy/);
  });
});
