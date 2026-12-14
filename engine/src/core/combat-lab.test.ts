import { describe, expect, it } from "vitest";
import { combatLabInput } from "./combat-lab";
import { calculate } from "./damage";
import {
  emptyCombatModifiers,
  simulateCombat,
  type CombatEvent,
  type CombatSimulationInput,
} from "./combat-simulation";
import { createEffectSelection } from "./effect-rules";
import { defaultBuild } from "./model";
import type { Catalog, Skill } from "./types";

const skill = (id: number, factors: Record<number, number>): Skill => ({
  id,
  name: { en: String(id), th: String(id) },
  job: 1513,
  maxLevel: 1,
  type: 0,
  tooltip: { en: "", th: "" },
  levels: {},
  factorsByLevel: {
    "1": Object.entries(factors).map(([order, value]) => ({
      FactorOrder: Number(order),
      FinalFactor: value,
      Precent: 0,
    })),
  },
});
const catalog: Catalog = {
  equipment: [],
  cards: [],
  enchants: [],
  skills: [
    skill(1510122, { 1: 2, 2: 10 }),
    skill(1513002, { 3: 2 }),
    skill(1512004, { 1: 200, 2: 20 }),
  ],
  targets: [
    {
      id: "target",
      name: "Target",
      level: 160,
      element: "Neutral",
      race: "Brute",
      size: "Large",
      finalPdmgRed: 0,
      pdef: null,
      verified: "test fixture",
    },
  ],
  elements: {
    order: ["Neutral", "Fire"],
    table: { Neutral: [100, 100], Fire: [50, 100] },
  },
  audit: { cases: [] },
  meta: { version: "test" },
};
const build = () => {
  const b = defaultBuild();
  Object.assign(b.stats, {
    patk: 1000,
    atkMultiplier: 2,
    dex: 1000,
    int: 100,
    increaseDex: 0,
    critDamage: 300,
    critRate: 50,
    critReduction: 0,
    finalPhysicalBonus: 0,
    finalDamageBonus: 0,
    elementEnhance: 0,
    neutralEnhance: 0,
    sizeEnhance: 0,
  });
  b.targetId = "target";
  b.skillLevels = { "1510122": 1, "1513002": 1, "1512004": 1 };
  Object.assign(b.combat, {
    falcon: true,
    falconChance: 100,
    falconModel: "client",
    birdCrit: true,
    wolf: true,
    wolfChance: 100,
    wolfModel: "client",
  });
  Object.assign(b.lab, {
    duration: 4,
    runs: 1,
    enforceLoadout: false,
    effects: [],
  });
  return b;
};
const event = (
  input: CombatSimulationInput,
  id: string,
  critical = false,
): CombatEvent => {
  const component = input.components!.find((p) => p.id === id)!;
  return {
    time: 0,
    sourceId: id,
    category: component.category,
    element: component.element,
    critical,
    baseHit: critical ? component.criticalHit! : component.hit,
    component,
  };
};
const hit = (b: ReturnType<typeof build>, id: string) =>
  combatLabInput(b, catalog).input.components!.find((p) => p.id === id)!.hit;
const hawkBase = (dex: number) => 2 * ((dex / 8) ** 1.8 + 100 * 2);

describe("client summon packets in combat lab", () => {
  it("keeps separate unaveraged bird packets and rolls crit only once", () => {
    const b = build();
    const original = structuredClone(b);
    const { input } = combatLabInput(b, catalog);
    const bird = input.components!.find((p) => p.id === "bird")!;
    expect(bird.hit).toBeCloseTo(hawkBase(1000));
    expect(bird.criticalHit).toBeCloseTo(hawkBase(1000) * 3);
    expect(bird.critChance).toBe(50);
    expect(bird.hit * 0.5 + bird.criticalHit! * 0.5).toBeCloseTo(
      calculate(b, catalog).components.find((p) => p.id === "bird")!.hit,
    );
    expect(b).toEqual(original);
  });

  it("uses static Crit DMG delta and reduction on critical bird packets", () => {
    const b = build();
    b.delta.critDamage = 50;
    b.stats.critReduction = 20;
    const { input } = combatLabInput(b, catalog);
    const e = event(input, "bird", true);
    expect(e.baseHit).toBeCloseTo(hawkBase(1000) * 3.3);
    expect(input.resolveHit!(e, emptyCombatModifiers())).toBeCloseTo(e.baseHit);
    expect(
      input.resolveHit!(e, { ...emptyCombatModifiers(), critDamageBonus: 200 }),
    ).toBeCloseTo(hawkBase(1000) * 5.3);
    expect(
      input.resolveHit!(event(input, "bird"), {
        ...emptyCombatModifiers(),
        critDamageBonus: 200,
      }),
    ).toBeCloseTo(hawkBase(1000));
  });

  it("applies timed Crit DMG only to critical bird packets during the interval", () => {
    const b = build();
    b.stats.critRate = 100;
    b.lab.effects = [
      {
        ...createEffectSelection("tiger"),
        enabled: true,
        affectedCategories: ["bird", "wolf"],
        manualIntervals: [{ start: 0, end: 2, stacks: 25 }],
      },
    ];
    const result = simulateCombat(combatLabInput(b, catalog).input);
    const bird = result.components.find((p) => p.id === "bird")!;
    expect(bird.hits).toBe(4);
    expect(bird.criticalHits).toBe(4);
    expect(bird.damage).toBeCloseTo(hawkBase(1000) * (2 * 5 + 2 * 3));
    expect(result.components.find((p) => p.id === "wolf")?.damage).toBeCloseTo(
      4 * 2000,
    );
  });

  it("recomputes nonlinear DEX while P.ATK-only changes affect Warg, not Hawk", () => {
    const b = build();
    const dex = structuredClone(b);
    dex.stats.dex = 1100;
    expect(hit(dex, "bird")).toBeCloseTo(hawkBase(1100));
    expect(hit(dex, "bird") / hit(b, "bird")).toBeGreaterThan(1.1);
    const patk = structuredClone(b);
    patk.stats.patk *= 2;
    expect(hit(patk, "bird")).toBe(hit(b, "bird"));
    expect(hit(patk, "wolf")).toBeCloseTo(hit(b, "wolf") * 2);
    const { input } = combatLabInput(b, catalog);
    const modifiers = { ...emptyCombatModifiers(), atkPercent: 100 };
    expect(input.resolveHit!(event(input, "bird"), modifiers)).toBeCloseTo(
      hawkBase(1000),
    );
    expect(input.resolveHit!(event(input, "wolf"), modifiers)).toBeCloseTo(
      3000,
    );
    expect(
      input.components!.find((p) => p.id === "wolf")?.criticalHit,
    ).toBeUndefined();
  });

  it("uses the Neutral summon counter and enhancement, independent of arrow enhancement", () => {
    const b = build();
    const fireCatalog = structuredClone(catalog);
    fireCatalog.targets[0].element = "Fire";
    b.attackElement = "Fire";
    b.stats.elementEnhance = 500;
    b.stats.neutralEnhance = 20;
    const { input } = combatLabInput(b, fireCatalog);
    expect(event(input, "bird").baseHit).toBeCloseTo(hawkBase(1000) * 0.7);
    const modified = input.resolveHit!(event(input, "bird"), {
      ...emptyCombatModifiers(),
      neutralEnhance: 80,
      shadowEnhance: 1000,
    });
    expect(modified).toBeCloseTo(hawkBase(1000) * 1.5);
  });

  it("keeps final/race/target bonuses in their additive buckets and boss independently", () => {
    const b = build();
    b.stats.finalDamageBonus = 20;
    const { input } = combatLabInput(b, catalog);
    expect(
      input.resolveHit!(event(input, "bird"), {
        ...emptyCombatModifiers(),
        finalDamageBonus: 30,
        raceDamagePercent: 10,
        targetElementBonusPercent: 20,
        bossDamagePercent: 50,
        independentMultiplier: 2,
      }),
    ).toBeCloseTo(hawkBase(1000) * 1.5 * 1.1 * 1.2 * 1.5 * 2);
  });

  it("keeps noncritical bird mode and measured-mode guards unchanged", () => {
    const b = build();
    b.combat.birdCrit = false;
    let input = combatLabInput(b, catalog).input;
    expect(
      input.components!.find((p) => p.id === "bird")?.criticalHit,
    ).toBeUndefined();
    expect(
      input.resolveHit!(event(input, "bird"), {
        ...emptyCombatModifiers(),
        critDamageBonus: 200,
      }),
    ).toBeCloseTo(hawkBase(1000));
    b.combat.falconModel = "measured";
    b.combat.falconHit = 1234;
    b.combat.birdCrit = true;
    input = combatLabInput(b, catalog).input;
    const measured = event(input, "bird");
    expect(measured.component.criticalHit).toBeUndefined();
    expect(measured.component.applyDynamicEffects).toBe(false);
    const modifiers = {
      ...emptyCombatModifiers(),
      atkPercent: 100,
      critDamageBonus: 200,
    };
    expect(input.resolveHit!(measured, modifiers)).toBe(1234);
    b.lab.applyToMeasured = true;
    input = combatLabInput(b, catalog).input;
    expect(input.resolveHit!(event(input, "bird"), modifiers)).toBeCloseTo(
      1851,
    );
  });
});
