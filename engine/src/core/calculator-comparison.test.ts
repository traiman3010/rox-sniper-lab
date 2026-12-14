import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  calculatorComparisonRequest,
  compareCalculatorBuilds,
} from "./calculator-comparison";
import { defaultBuild } from "./model";
import type { Catalog, Target } from "./types";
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
describe("calculator-only paired comparison", () => {
  it("recomputes nonlinear Hawk damage under DEX change and preserves both builds", async () => {
    const base = defaultBuild();
    base.lab.runs = 4;
    base.lab.effects = [];
    base.combat.falcon = true;
    base.combat.falconModel = "client";
    base.combat.falconChance = 100;
    base.skillLevels = { "1510122": 10, "1510124": 10, "1513002": 10 };
    const next = structuredClone(base);
    next.stats.dex *= 1.1;
    const before = structuredClone([base, next]);
    const result = await compareCalculatorBuilds(
      base,
      next,
      catalog,
      "test:held-baseline",
    );
    expect(result.duration).toBe(60);
    expect(result.total?.dps.baselineIndex).toBe(100);
    expect(
      result.components.find((p) => p.id === "normal")?.dps.diffPercent,
    ).toBe(0);
    expect(
      result.components.find((p) => p.id === "bird")?.dps.diffPercent,
    ).toBeGreaterThan(10);
    expect(result.total?.dps.diffPercent).toBeGreaterThan(0);
    expect(result.coverage.status).toBe("partial");
    expect(result.modelUncertainty.quantified).toBe(false);
    expect([base, next]).toEqual(before);
  });
  it("requires matching target reductions and scenario", () => {
    const base = defaultBuild(),
      next = structuredClone(base);
    next.stats.critReduction = 20;
    expect(() =>
      calculatorComparisonRequest(base, next, catalog, "test"),
    ).toThrow("เป้าหมาย");
    next.stats.critReduction = base.stats.critReduction;
    next.targetReductionOverride = 10;
    expect(() =>
      calculatorComparisonRequest(base, next, catalog, "test"),
    ).toThrow("เป้าหมาย");
  });
  it("rejects reuse of measured summon/noncrit/extra damage after stat changes", () => {
    const base = defaultBuild();
    base.combat.falcon = true;
    base.combat.falconHit = 100;
    let next = structuredClone(base);
    next.stats.dex += 100;
    expect(() =>
      calculatorComparisonRequest(base, next, catalog, "test"),
    ).toThrow("Falcon");
    base.combat.falcon = false;
    base.stats.critRate = 50;
    base.stats.nonCritHit = 100;
    next = structuredClone(base);
    next.stats.patk += 100;
    expect(() =>
      calculatorComparisonRequest(base, next, catalog, "test"),
    ).toThrow("ฮิตไม่คริ");
    base.stats.critRate = 100;
    base.stats.nonCritHit = 0;
    base.extraProcs = [
      { id: "measured", name: "Measured", damage: 50, rate: 1, enabled: true },
    ];
    next = structuredClone(base);
    next.stats.dex += 100;
    expect(() =>
      calculatorComparisonRequest(base, next, catalog, "test"),
    ).toThrow("ดาเมจเสริม");
  });
  it("allows cadence-only change without inventing new measured damage scaling", () => {
    const base = defaultBuild();
    base.combat.falcon = true;
    base.combat.falconHit = 100;
    const next = structuredClone(base);
    next.stats.attackRate = 2;
    expect(
      calculatorComparisonRequest(base, next, catalog, "test").context
        .characterUid,
    ).toBe("hypothetical:calculator-baseline");
  });
  it("rejects invalid derived P.ATK rather than clamping it into a ranking", () => {
    const base = defaultBuild(),
      next = structuredClone(base);
    next.stats.patk = -1;
    expect(() =>
      calculatorComparisonRequest(base, next, catalog, "test"),
    ).toThrow("ขอบเขต");
  });
  it("bounds normal and Precision probabilities while retaining recorded Final Crit", () => {
    const base = defaultBuild();
    base.stats.critRate = 117;
    base.combat.precision = true;
    base.skillLevels["1512009"] = 10;
    const request = calculatorComparisonRequest(
      base,
      structuredClone(base),
      catalog,
      "test",
    );
    expect(base.stats.critRate).toBe(117);
    expect(request.baseline.input.criticalChance).toBe(100);
    expect(
      request.baseline.input.components?.find((p) => p.id === "precision")
        ?.critChance,
    ).toBe(100);
  });
});
