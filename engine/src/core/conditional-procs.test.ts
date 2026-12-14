import { describe, expect, it } from "vitest";
import { simulateCombat } from "./combat-simulation";
import type {
  CombatSimulationInput,
  CombatSimulationResult,
  ScheduledComponent,
} from "./combat-simulation";

const component = (
  id: string,
  chancePercent: number,
  patch: Partial<ScheduledComponent> = {},
): ScheduledComponent => ({
  id,
  label: id,
  category: "bird",
  hit: 10,
  rate: 0,
  element: "Neutral",
  triggeredBy: { categories: ["normal"], chancePercent },
  ...patch,
});

const child = (
  id = "child",
  parent = "parent",
  patch: Partial<NonNullable<ScheduledComponent["triggeredBy"]>> = {},
) =>
  component(id, 100, {
    triggeredBy: {
      categories: ["normal"],
      chancePercent: 100,
      afterFailureOf: parent,
      ...patch,
    },
  });

const input = (
  components: ScheduledComponent[],
  patch: Partial<CombatSimulationInput> = {},
): CombatSimulationInput => ({
  duration: 8,
  seed: 42,
  attackRate: 1,
  criticalChance: 0,
  normal: { nonCriticalHit: 100, criticalHit: 200, element: "Neutral" },
  target: { kind: "Boss", element: "Neutral" },
  baseline: {
    critDamageMultiplier: 2,
    atkMultiplier: 1,
    elementEnhancePercent: 0,
    finalDamageBonusPercent: 0,
  },
  components,
  effects: [],
  ...patch,
});

const hitTimes = (result: CombatSimulationResult, id: string) =>
  result.trace
    .filter((event) => event.type === "hit" && event.sourceId === id)
    .map((event) => event.time);

describe("explicit failure-dependent component procs", () => {
  it("suppresses the child on every successful parent roll", () => {
    const result = simulateCombat(input([component("parent", 100), child()]));
    expect(hitTimes(result, "parent")).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(hitTimes(result, "child")).toEqual([]);
  });

  it("treats an eligible 0% parent as a failed roll, never an independent child", () => {
    const result = simulateCombat(input([component("parent", 0), child()]));
    expect(hitTimes(result, "parent")).toEqual([]);
    expect(hitTimes(result, "child")).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const disabled = simulateCombat(
      input([
        component("parent", 0),
        child("child", "parent", { chancePercent: 0 }),
      ]),
    );
    expect(hitTimes(disabled, "child")).toEqual([]);
  });

  it("partitions random parent successes and failures on the same base packet", () => {
    const result = simulateCombat(
      input([component("parent", 37), child()], { duration: 100 }),
    );
    const parent = new Set(hitTimes(result, "parent"));
    const fallback = new Set(hitTimes(result, "child"));
    expect(parent.size).toBeGreaterThan(0);
    expect(fallback.size).toBeGreaterThan(0);
    expect(parent.size + fallback.size).toBe(100);
    for (let time = 0; time < 100; time++)
      expect(Number(parent.has(time)) + Number(fallback.has(time))).toBe(1);
  });

  it("evaluates parents before children regardless of caller order, preserving seeded outcomes", () => {
    const parent = component("parent", 37);
    const fallback = child("child", "parent", { chancePercent: 61 });
    const first = simulateCombat(input([parent, fallback], { duration: 100 }));
    const reversed = simulateCombat(
      input([fallback, parent], { duration: 100 }),
    );
    for (const id of ["normal", "parent", "child"])
      expect(hitTimes(reversed, id)).toEqual(hitTimes(first, id));
    expect(reversed.totalDamage).toBe(first.totalDamage);
  });

  it("does not mistake parent cooldown ineligibility for a failed roll by default", () => {
    const parent = component("parent", 100, {
      triggeredBy: {
        categories: ["normal"],
        chancePercent: 100,
        cooldownSeconds: 3,
      },
    });
    const result = simulateCombat(input([parent, child()]));
    expect(hitTimes(result, "parent")).toEqual([0, 3, 6]);
    expect(hitTimes(result, "child")).toEqual([]);
    const explicit = simulateCombat(
      input([parent, child("child", "parent", { failureMode: "failed-roll" })]),
    );
    expect(explicit).toEqual(result);
  });

  it("permits cooldown fallback only with explicit not-triggered and keeps the child's own cooldown", () => {
    const parent = component("parent", 100, {
      triggeredBy: {
        categories: ["normal"],
        chancePercent: 100,
        cooldownSeconds: 3,
      },
    });
    const result = simulateCombat(
      input([
        parent,
        child("child", "parent", { failureMode: "not-triggered" }),
      ]),
    );
    expect(hitTimes(result, "parent")).toEqual([0, 3, 6]);
    expect(hitTimes(result, "child")).toEqual([1, 2, 4, 5, 7]);
    const ownCooldown = simulateCombat(
      input([
        parent,
        child("child", "parent", {
          failureMode: "not-triggered",
          cooldownSeconds: 3,
        }),
      ]),
    );
    expect(hitTimes(ownCooldown, "child")).toEqual([1, 4, 7]);
  });

  it.each(["failed-roll", "not-triggered"] as const)(
    "%s never fabricates parent failure from a category or source mismatch",
    (failureMode) => {
      for (const trigger of [
        { categories: ["skill" as const], chancePercent: 0 },
        {
          categories: ["normal" as const],
          sourceIds: ["precision"],
          chancePercent: 0,
        },
      ]) {
        const result = simulateCombat(
          input([
            component("parent", 0, { triggeredBy: trigger }),
            child("child", "parent", { failureMode }),
          ]),
        );
        expect(hitTimes(result, "parent")).toEqual([]);
        expect(hitTimes(result, "child")).toEqual([]);
      }
    },
  );

  it("keeps dependency-ineligible parents distinct from eligible child failure", () => {
    const suppressed = simulateCombat(
      input([
        child("grandchild", "child", { failureMode: "not-triggered" }),
        child("child", "parent", { chancePercent: 0 }),
        component("parent", 100),
      ]),
    );
    expect(hitTimes(suppressed, "child")).toEqual([]);
    expect(hitTimes(suppressed, "grandchild")).toEqual([]);
    const actualFailure = simulateCombat(
      input([
        child("grandchild", "child"),
        child("child", "parent", { chancePercent: 0 }),
        component("parent", 0),
      ]),
    );
    expect(hitTimes(actualFailure, "grandchild")).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
  });

  it("honors both child and parent source filters on original skill packets", () => {
    const precision: ScheduledComponent = {
      id: "precision",
      label: "Precision",
      category: "skill",
      hit: 100,
      rate: 1,
      element: "Neutral",
    };
    const result = simulateCombat(
      input([
        precision,
        component("parent", 0, {
          triggeredBy: {
            categories: ["skill"],
            sourceIds: ["precision"],
            chancePercent: 0,
          },
        }),
        child("child", "parent", { categories: ["normal", "skill"] }),
        child("other-child", "parent", {
          categories: ["skill"],
          sourceIds: ["normal"],
        }),
      ]),
    );
    expect(hitTimes(result, "child")).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(hitTimes(result, "other-child")).toEqual([]);
  });

  it("never reuses a failure from another base packet at the same timestamp", () => {
    const result = simulateCombat(
      input([
        component("precision", 0, {
          category: "skill",
          triggeredBy: undefined,
          rate: 1,
        }),
        component("parent", 0),
        child("child", "parent", {
          categories: ["normal", "skill"],
          failureMode: "not-triggered",
        }),
      ]),
    );
    // Normal packets fail the parent roll; simultaneous Precision packets do
    // not match its categories and cannot inherit the previous normal failure.
    expect(hitTimes(result, "child")).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("rolls the child's probability once per qualifying parent failure", () => {
    const independent = simulateCombat(input([component("child", 37)]));
    const dependent = simulateCombat(
      input([
        component("parent", 0),
        child("child", "parent", { chancePercent: 37 }),
      ]),
    );
    expect(hitTimes(dependent, "child")).toEqual(
      hitTimes(independent, "child"),
    );
  });

  it("uses roll success rather than zero damage or absent delayed damage as parent absence", () => {
    for (const patch of [
      { hit: 0 },
      {
        triggeredBy: {
          categories: ["normal" as const],
          chancePercent: 100,
          delaySeconds: 10,
        },
      },
    ]) {
      const result = simulateCombat(
        input([component("parent", 100, patch), child()]),
      );
      expect(hitTimes(result, "child")).toEqual([]);
    }
    const zeroBase = simulateCombat(
      input([component("parent", 0), child()], {
        normal: { nonCriticalHit: 0, criticalHit: 0, element: "Neutral" },
      }),
    );
    expect(hitTimes(zeroBase, "child")).toHaveLength(8);
  });

  it("never recursively evaluates dependencies on generated skill packets", () => {
    const result = simulateCombat(
      input([
        component("parent", 0),
        child("child", "parent", { categories: ["normal", "skill"] }),
        component("generated-skill", 100, { category: "skill" }),
      ]),
    );
    expect(hitTimes(result, "child")).toHaveLength(8);
    expect(hitTimes(result, "generated-skill")).toHaveLength(8);
  });

  it("rejects missing and regular-cadence parents, including the automatic normal component", () => {
    expect(() => simulateCombat(input([child("child", "missing")]))).toThrow(
      /existing triggered component/,
    );
    expect(() => simulateCombat(input([child("child", "normal")]))).toThrow(
      /existing triggered component/,
    );
    const regular = component("parent", 0, { triggeredBy: undefined, rate: 1 });
    expect(() => simulateCombat(input([regular, child()]))).toThrow(
      /existing triggered component/,
    );
  });

  it("rejects self and multi-node cycles even when the simulation has no packets", () => {
    expect(() =>
      simulateCombat(input([child("child", "child")], { duration: 0 })),
    ).toThrow(/Cyclic/);
    expect(() =>
      simulateCombat(input([child("a", "b"), child("b", "a")])),
    ).toThrow(/Cyclic/);
  });

  it("rejects malformed dependency IDs and failure modes without an explicit dependency", () => {
    expect(() => simulateCombat(input([child("child", "")]))).toThrow(
      /afterFailureOf/,
    );
    expect(() =>
      simulateCombat(
        input([
          component("parent", 0, {
            triggeredBy: {
              categories: ["normal"],
              chancePercent: 0,
              failureMode: "not-triggered",
            },
          }),
        ]),
      ),
    ).toThrow(/failureMode/);
    const malformed = child("child", "parent", {
      failureMode: "unexpected" as "failed-roll",
    });
    expect(() =>
      simulateCombat(input([component("parent", 0), malformed])),
    ).toThrow(/failureMode/);
  });

  it("keeps independent procs independent and deterministic without dependency fields", () => {
    const original = input([
      component("parent", 100),
      component("child", 100),
      component("random", 37),
    ]);
    const untouched = JSON.stringify(original);
    const result = simulateCombat(original);
    expect(hitTimes(result, "parent")).toHaveLength(8);
    expect(hitTimes(result, "child")).toHaveLength(8);
    expect(hitTimes(result, "random")).toEqual([1, 5]);
    expect(
      result.trace
        .filter((event) => event.type === "hit")
        .slice(0, 7)
        .map(({ time, sourceId }) => [time, sourceId]),
    ).toEqual([
      [0, "normal"],
      [0, "parent"],
      [0, "child"],
      [1, "normal"],
      [1, "parent"],
      [1, "child"],
      [1, "random"],
    ]);
    expect(simulateCombat(original)).toEqual(result);
    expect(JSON.stringify(original)).toBe(untouched);
    const extraDependent = simulateCombat({
      ...original,
      components: [
        ...original.components!,
        child("disabled", "random", { chancePercent: 0 }),
      ],
    });
    for (const id of ["parent", "child", "random", "normal"])
      expect(hitTimes(extraDependent, id)).toEqual(hitTimes(result, id));
  });
});
