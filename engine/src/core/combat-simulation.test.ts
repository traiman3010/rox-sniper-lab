import { describe, expect, it } from "vitest";
import { simulateCombat, simulateCombatSpread } from "./combat-simulation";
import type { CombatSimulationInput } from "./combat-simulation";
import { createEffectSelection } from "./effect-rules";
import type { EffectId, EffectSelection } from "./effect-rules";

const input = (
  patch: Partial<CombatSimulationInput> = {},
): CombatSimulationInput => ({
  duration: 10,
  seed: 42,
  attackRate: 1,
  criticalChance: 100,
  normal: { nonCriticalHit: 100, criticalHit: 300, element: "Neutral" },
  target: { kind: "Boss", element: "Neutral", race: "Brute" },
  baseline: {
    critDamageMultiplier: 3,
    atkMultiplier: 2,
    elementEnhancePercent: 100,
    shadowEnhancePercent: 10,
    finalDamageBonusPercent: 0,
  },
  effects: [],
  ...patch,
});
const selected = (
  id: EffectId,
  patch: Partial<EffectSelection> = {},
): EffectSelection => ({
  ...createEffectSelection(id),
  enabled: true,
  ...patch,
});

describe("seeded damage-packet timeline", () => {
  it("generates seeded summon packets from arrows instead of expected-rate cadence", () => {
    const r = simulateCombat(
      input({
        duration: 5,
        components: [
          {
            id: "bird",
            label: "Bird",
            category: "bird",
            hit: 1000,
            rate: 999,
            element: "Neutral",
            triggeredBy: { categories: ["normal"], chancePercent: 100 },
          },
        ],
      }),
    );
    expect(r.components.find((c) => c.id === "bird")?.hits).toBe(5);
    expect(r.totalDamage).toBe(5 * 300 + 5 * 1000);
    expect(
      r.warnings.some((w) => w.includes("replaces the regular rate")),
    ).toBe(true);
  });
  it("observes summon ICD and delay at exact fight boundaries", () => {
    const r = simulateCombat(
      input({
        duration: 5,
        components: [
          {
            id: "wolf",
            label: "Wolf",
            category: "wolf",
            hit: 1000,
            rate: 0,
            element: "Neutral",
            triggeredBy: {
              categories: ["normal"],
              chancePercent: 100,
              cooldownSeconds: 2,
              delaySeconds: 1,
            },
          },
        ],
      }),
    );
    const hits = r.trace.filter(
      (event) => event.type === "hit" && event.sourceId === "wolf",
    );
    expect(hits.map((event) => event.time)).toEqual([1, 3]);
  });
  it("processes delayed summons against the buff state at their actual damage time", () => {
    const r = simulateCombat(
      input({
        duration: 5,
        components: [
          {
            id: "bird",
            label: "Bird",
            category: "bird",
            hit: 1000,
            rate: 0,
            element: "Neutral",
            applyDynamicEffects: true,
            triggeredBy: {
              categories: ["normal"],
              chancePercent: 100,
              cooldownSeconds: 2,
              delaySeconds: 1,
            },
          },
        ],
        effects: [
          selected("flash", {
            affectedCategories: ["normal", "bird"],
            flashDamageBucket: "independent",
            manualIntervals: [{ start: 2, end: 4, stacks: 1 }],
          }),
        ],
      }),
    );
    expect(r.components.find((c) => c.id === "bird")?.damage).toBeCloseTo(2840);
    expect(
      r.trace.every(
        (event, index, trace) =>
          index === 0 || event.time >= trace[index - 1].time,
      ),
    ).toBe(true);
  });
  it("summons roll only on selected original source IDs, never traps or generated chains", () => {
    const r = simulateCombat(
      input({
        attackRate: 0,
        duration: 3,
        components: [
          {
            id: "precision",
            label: "Precision",
            category: "skill",
            hit: 100,
            rate: 1,
            element: "Neutral",
          },
          {
            id: "trap",
            label: "Trap",
            category: "skill",
            hit: 100,
            rate: 1,
            element: "Neutral",
          },
          {
            id: "bird",
            label: "Bird",
            category: "bird",
            hit: 1000,
            rate: 0,
            element: "Neutral",
            triggeredBy: {
              categories: ["skill"],
              sourceIds: ["precision"],
              chancePercent: 100,
            },
          },
          {
            id: "wolf",
            label: "Wolf",
            category: "wolf",
            hit: 1000,
            rate: 0,
            element: "Neutral",
            triggeredBy: { categories: ["bird"], chancePercent: 100 },
          },
        ],
      }),
    );
    expect(r.components.find((c) => c.id === "bird")?.hits).toBe(3);
    expect(r.components.find((c) => c.id === "wolf")?.hits).toBe(0);
    const chain = simulateCombat(
      input({
        duration: 3,
        components: [
          {
            id: "generated-skill",
            label: "Synthetic",
            category: "skill",
            hit: 100,
            rate: 0,
            element: "Neutral",
            triggeredBy: { categories: ["normal"], chancePercent: 100 },
          },
          {
            id: "bird",
            label: "Bird",
            category: "bird",
            hit: 1000,
            rate: 0,
            element: "Neutral",
            triggeredBy: { categories: ["skill"], chancePercent: 100 },
          },
        ],
      }),
    );
    expect(chain.components.find((c) => c.id === "bird")?.hits).toBe(0);
  });
  it("zero-chance and no-arrow summons generate no packets", () => {
    const bird = {
      id: "bird",
      label: "Bird",
      category: "bird" as const,
      hit: 1000,
      rate: 9,
      element: "Neutral",
      triggeredBy: { categories: ["normal" as const], chancePercent: 0 },
    };
    expect(
      simulateCombat(input({ components: [bird] })).components.find(
        (c) => c.id === "bird",
      )?.hits,
    ).toBe(0);
    expect(
      simulateCombat(
        input({
          attackRate: 0,
          components: [
            {
              ...bird,
              triggeredBy: { ...bird.triggeredBy, chancePercent: 100 },
            },
          ],
        }),
      ).components.find((c) => c.id === "bird")?.hits,
    ).toBe(0);
  });
  it("does not infer a missed arrow from missing normal damage input", () => {
    const r = simulateCombat(
      input({
        duration: 3,
        criticalChance: 0,
        normal: { nonCriticalHit: 0, criticalHit: 0, element: "Neutral" },
        components: [
          {
            id: "bird",
            label: "Bird",
            category: "bird",
            hit: 1000,
            rate: 0,
            element: "Neutral",
            triggeredBy: { categories: ["normal"], chancePercent: 100 },
          },
        ],
      }),
    );
    expect(r.components.find((c) => c.id === "bird")?.hits).toBe(3);
  });
  it("summon proc spread varies across seeds while retaining reproducibility", () => {
    const stochastic = input({
      duration: 20,
      attackRate: 5,
      components: [
        {
          id: "bird",
          label: "Bird",
          category: "bird",
          hit: 1000,
          rate: 0,
          element: "Neutral",
          triggeredBy: { categories: ["normal"], chancePercent: 30 },
        },
      ],
    });
    const a = simulateCombatSpread(stochastic, 15);
    expect(a).toEqual(simulateCombatSpread(stochastic, 15));
    expect(a.p95Dps).toBeGreaterThan(a.p05Dps);
    const disabled = simulateCombat({
      ...stochastic,
      components: [
        ...stochastic.components!,
        {
          id: "wolf",
          label: "Wolf",
          category: "wolf",
          hit: 1000,
          rate: 0,
          element: "Neutral",
          triggeredBy: { categories: ["normal"], chancePercent: 0 },
        },
      ],
    });
    expect(disabled.components.find((c) => c.id === "bird")?.hits).toBe(
      a.firstRun.components.find((c) => c.id === "bird")?.hits,
    );
  });
  it("has exact no-effect and zero-duration boundaries", () => {
    const baseline = simulateCombat(input());
    expect(baseline.totalDamage).toBe(3000);
    expect(baseline.dps).toBe(300);
    expect(baseline.components[0].hits).toBe(10);
    expect(simulateCombat(input({ duration: 0 })).totalDamage).toBe(0);
    expect(simulateCombat(input({ attackRate: 0 })).dps).toBe(0);
  });
  it("uses a half-open timeline and fractional final curve bucket", () => {
    const r = simulateCombat(input({ duration: 2.5 }));
    expect(r.components[0].hits).toBe(3);
    expect(r.curve.at(-1)?.dps).toBe(600);
    expect(r.curve.at(-1)?.cumulativeDamage).toBe(r.totalDamage);
  });
  it("adds Tiger 200 percentage points only to critical damage, then expires exactly", () => {
    const effect = selected("tiger", { cooldownStarts: "trigger" });
    const r = simulateCombat(input({ duration: 21, effects: [effect] }));
    // t=0 triggers AFTER hit; t=1..9 get crit ratio (3+2)/3.
    expect(r.totalDamage).toBe(21 * 300 + 9 * 200);
    expect(r.effects[0].triggers).toBe(2);
    expect(r.effects[0].uptime).toBeCloseTo(11 / 21);
    const noncrit = simulateCombat(
      input({ criticalChance: 0, effects: [effect] }),
    );
    expect(noncrit.totalDamage).toBe(1000);
    expect(noncrit.effects[0].contributedDamage).toBe(0);
  });
  it("does not turn Tiger into a multiplier on a fixed bird stream", () => {
    const r = simulateCombat(
      input({
        effects: [selected("tiger", { cooldownStarts: "trigger" })],
        components: [
          {
            id: "bird",
            label: "Bird",
            category: "bird",
            hit: 1000,
            rate: 1,
            element: "Neutral",
          },
        ],
      }),
    );
    expect(r.components.find((c) => c.id === "bird")?.damage).toBe(10000);
  });
  it("Faceworm adds a separate hit only to Neutral critical NORMAL attacks", () => {
    const effect = selected("faceworm", { includeStaticStats: false });
    const r = simulateCombat(
      input({
        effects: [effect],
        components: [
          {
            id: "precision",
            label: "Precision",
            category: "skill",
            hit: 100,
            criticalHit: 300,
            critChance: 100,
            rate: 1,
            element: "Neutral",
          },
        ],
      }),
    );
    expect(r.components.find((c) => c.id === "effect:faceworm")?.damage).toBe(
      300,
    );
    expect(r.effects[0].triggers).toBe(10);
    expect(r.totalDamage).toBeCloseTo(
      r.components.reduce((sum, c) => sum + c.unbuffedDamage, 0) +
        r.effects.reduce((sum, e) => sum + e.contributedDamage, 0),
    );
    expect(
      simulateCombat(
        input({ criticalChance: 0, effects: [effect] }),
      ).components.some((c) => c.id === "effect:faceworm"),
    ).toBe(false);
    expect(
      simulateCombat(
        input({
          normal: { nonCriticalHit: 100, criticalHit: 300, element: "Shadow" },
          effects: [effect],
        }),
      ).effects[0].triggers,
    ).toBe(0);
  });
  it("Faceworm poison is 60%, refine cap ambiguity excludes rather than guesses", () => {
    const r = simulateCombat(
      input({
        target: { kind: "Boss", element: "Neutral", poisoned: true },
        effects: [selected("faceworm", { includeStaticStats: false })],
      }),
    );
    expect(r.components.find((c) => c.id === "effect:faceworm")?.damage).toBe(
      1800,
    );
    const unresolved = simulateCombat(
      input({ effects: [selected("faceworm", { weaponRefine: 12 })] }),
    );
    expect(unresolved.effects[0].included).toBe(false);
    expect(unresolved.totalDamage).toBe(3000);
  });
  it("never uses a card additional hit as an automatic extra proc roll", () => {
    const effects = [
      selected("faceworm", { includeStaticStats: false }),
      selected("mystic", { stackExpiry: "refresh-all" }),
    ];
    const r = simulateCombat(input({ effects }));
    expect(r.effects.find((e) => e.id === "mystic")?.triggers).toBe(10);
  });
  it("Flash excludes unresolved branch/bucket/CD instead of assigning max uptime", () => {
    const unresolved = simulateCombat(input({ effects: [selected("flash")] }));
    expect(unresolved.effects[0].included).toBe(false);
    expect(unresolved.totalDamage).toBe(3000);
    const flash = selected("flash", {
      chancePercent: 100,
      cooldownStarts: "trigger",
      flashDamageBucket: "independent",
    });
    const r = simulateCombat(input({ duration: 25, effects: [flash] }));
    expect(r.effects[0].triggers).toBe(3);
    expect(r.effects[0].uptime).toBeCloseTo(13 / 25);
    expect(r.totalDamage).toBeCloseTo(25 * 300 + 10 * 300 * 0.84);
    const expiry = simulateCombat(
      input({
        duration: 25,
        effects: [{ ...flash, cooldownStarts: "expiry" }],
      }),
    );
    expect(expiry.effects[0].triggers).toBe(2);
  });
  it("stack expiry distinguishes refresh-all and individual lifetimes across idle periods", () => {
    const normalOff = input({
      attackRate: 0,
      duration: 25,
      components: [
        {
          id: "shots",
          label: "Shots",
          category: "normal",
          hit: 100,
          rate: 0,
          element: "Neutral",
          times: [0, 10, 21],
          applyDynamicEffects: true,
        },
      ],
      effects: [selected("mystic", { stackExpiry: "refresh-all" })],
    });
    const shared = simulateCombat(normalOff);
    const individual = simulateCombat({
      ...normalOff,
      effects: [selected("mystic", { stackExpiry: "individual" })],
    });
    expect(shared.effects[0].meanStacks).toBeCloseTo((10 + 22 + 12) / 25);
    expect(individual.effects[0].meanStacks).toBeLessThan(
      shared.effects[0].meanStacks,
    );
    expect(shared.totalDamage).toBeGreaterThan(individual.totalDamage);
  });
  it("Vesper II applies additive ATK and Final DMG buckets, not 9% total damage", () => {
    const r = simulateCombat(
      input({
        duration: 2,
        effects: [
          selected("vesper", {
            improvedLevel: 2,
            chancePercent: 100,
            stackExpiry: "refresh-all",
          }),
        ],
      }),
    );
    expect(r.totalDamage).toBeCloseTo(300 + 300 * (2.09 / 2) * 1.048);
    expect(r.effects[0].peakStacks).toBe(2);
  });
  it("explicit before-hit order changes the triggering damage", () => {
    const r = simulateCombat(
      input({
        duration: 1,
        effects: [
          selected("tiger", {
            cooldownStarts: "trigger",
            activationOrder: "before-hit",
          }),
        ],
      }),
    );
    expect(r.totalDamage).toBeCloseTo(500);
  });
  it("Ultraman/Tenma share no implicit boss stacking decision", () => {
    const effects = [
      selected("ultraman", { chancePercent: 100, cooldownStarts: "trigger" }),
      selected("tenma", { chancePercent: 100, cooldownStarts: "trigger" }),
    ];
    const missing = simulateCombat(input({ effects }));
    expect(missing.effects.every((e) => !e.included)).toBe(true);
    const additive = simulateCombat(
      input({ duration: 2, effects, bossStacking: "additive" }),
    );
    const highest = simulateCombat(
      input({ duration: 2, effects, bossStacking: "highest" }),
    );
    const independent = simulateCombat(
      input({ duration: 2, effects, bossStacking: "independent" }),
    );
    expect(additive.totalDamage).toBeCloseTo(300 + 300 * 1.375 * 1.4);
    expect(highest.totalDamage).toBeCloseTo(300 + 300 * 1.375 * 1.2);
    expect(independent.totalDamage).toBeCloseTo(300 + 300 * 1.375 * 1.44);
  });
  it("Tenma cannot trigger on normal monsters, equal elements require explicit choice", () => {
    const tenma = selected("tenma", {
      chancePercent: 100,
      cooldownStarts: "trigger",
    });
    const r = simulateCombat(
      input({
        target: { kind: "normal", element: "Neutral" },
        effects: [tenma],
        bossStacking: "additive",
      }),
    );
    expect(r.effects[0].triggers).toBe(0);
    const tie = simulateCombat(
      input({
        baseline: { ...input().baseline, shadowEnhancePercent: 100 },
        effects: [tenma],
        bossStacking: "additive",
      }),
    );
    expect(tie.effects[0].included).toBe(false);
  });
  it("Hurt Mind requires at least one of its named target statuses", () => {
    const effect = selected("hurt-mind", { stackExpiry: "refresh-all" });
    expect(
      simulateCombat(input({ effects: [effect] })).effects[0].triggers,
    ).toBe(0);
    expect(
      simulateCombat(
        input({
          effects: [effect],
          target: { kind: "Boss", element: "Neutral", statuses: ["Stun"] },
        }),
      ).effects[0].triggers,
    ).toBe(10);
  });
  it("static equipment bonuses require explicit source mode and correct target", () => {
    const bell = selected("cat-bell", {
      improvedLevel: 2,
      includeStaticStats: true,
    });
    expect(simulateCombat(input({ effects: [bell] })).totalDamage).toBeCloseTo(
      3690,
    );
    expect(
      simulateCombat(
        input({ effects: [{ ...bell, includeStaticStats: false }] }),
      ).totalDamage,
    ).toBe(3000);
    expect(
      simulateCombat(
        input({
          target: { kind: "Boss", element: "Neutral", race: "Demon" },
          effects: [bell],
        }),
      ).totalDamage,
    ).toBe(3000);
  });
  it("manual buff intervals integrate exact uptime without invented proc chance", () => {
    const flash = selected("flash", {
      flashDamageBucket: "independent",
      manualIntervals: [{ start: 2, end: 6, stacks: 1 }],
    });
    const r = simulateCombat(input({ effects: [flash] }));
    expect(r.effects[0].uptime).toBeCloseTo(0.4);
    expect(r.effects[0].triggers).toBe(0);
    expect(r.totalDamage).toBeCloseTo(3000 + 4 * 300 * 0.84);
    expect(() =>
      simulateCombat(
        input({
          effects: [
            {
              ...flash,
              manualIntervals: [
                { start: 2, end: 6, stacks: 1 },
                { start: 5, end: 7, stacks: 1 },
              ],
            },
          ],
        }),
      ),
    ).toThrow(/non-overlapping/);
  });
  it("manual Tenma retains its selected element boost without simulated triggers", () => {
    const r = simulateCombat(
      input({
        duration: 2,
        bossStacking: "additive",
        effects: [
          selected("tenma", {
            manualIntervals: [{ start: 0, end: 2, stacks: 1 }],
          }),
        ],
      }),
    );
    expect(r.effects[0].triggers).toBe(0);
    expect(r.totalDamage).toBeCloseTo(600 * 1.375 * 1.2);
  });
  it("does not create an ICD for stack buffs whose stated cooldown is zero", () => {
    const r = simulateCombat(
      input({
        effects: [
          selected("mystic", {
            stackExpiry: "refresh-all",
            cooldownStarts: "expiry",
          }),
        ],
      }),
    );
    expect(r.effects[0].triggers).toBe(10);
    expect(r.effects[0].peakStacks).toBe(10);
  });
  it("explicit measured components are fixed by default even when affected categories match", () => {
    const r = simulateCombat(
      input({
        effects: [selected("tiger", { cooldownStarts: "trigger" })],
        components: [
          {
            id: "measured",
            label: "Measured skill",
            category: "skill",
            hit: 1000,
            criticalHit: 1000,
            critChance: 100,
            rate: 1,
            element: "Neutral",
          },
        ],
      }),
    );
    expect(r.components.find((c) => c.id === "measured")?.damage).toBe(10000);
  });
  it("exact resolver replaces approximate hit scaling and attribution reconciles", () => {
    const r = simulateCombat(
      input({
        effects: [
          selected("tiger", { cooldownStarts: "trigger" }),
          selected("mystic", { stackExpiry: "refresh-all" }),
        ],
        resolveHit: (event, modifiers) =>
          event.baseHit +
          (event.critical ? modifiers.critDamageBonus : 0) +
          modifiers.neutralEnhance,
      }),
    );
    const baseline = r.components.reduce((sum, c) => sum + c.unbuffedDamage, 0);
    expect(r.totalDamage).toBeCloseTo(
      baseline + r.effects.reduce((sum, e) => sum + e.contributedDamage, 0),
    );
  });
  it("reproduces stochastic runs with seeded independent effect streams", () => {
    const stochastic = input({
      duration: 90,
      attackRate: 5,
      criticalChance: 50,
      effects: [selected("golden-orb", { improvedLevel: 2 })],
    });
    expect(simulateCombat(stochastic)).toEqual(simulateCombat(stochastic));
    const spread = simulateCombatSpread(stochastic, 12);
    expect(spread.p95Dps).toBeGreaterThanOrEqual(spread.p05Dps);
    expect(spread.standardDeviation).toBeGreaterThan(0);
    expect(spread).toEqual(simulateCombatSpread(stochastic, 12));
  });
  it("rejects nonfinite values, duplicate IDs and impossible resource bounds", () => {
    expect(() => simulateCombat(input({ attackRate: Infinity }))).toThrow();
    expect(() =>
      simulateCombat(
        input({ baseline: { ...input().baseline, atkMultiplier: 0 } }),
      ),
    ).toThrow();
    expect(() =>
      simulateCombat(
        input({
          components: [
            {
              id: "normal",
              label: "Duplicate",
              category: "skill",
              hit: 1,
              rate: 1,
              element: "Neutral",
            },
          ],
        }),
      ),
    ).toThrow(/unique/);
    expect(() =>
      simulateCombat(input({ duration: 3600, attackRate: 100 })),
    ).toThrow(/packets/);
  });
});
