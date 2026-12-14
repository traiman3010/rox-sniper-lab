import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  createOwnedRuneDpsModel,
  searchOwnedRuneDps,
  type OwnedRuneDpsRequest,
} from "./owned-rune-dps";
import { compareCharacterStatChanges } from "./character-combat-comparison";
import { emptyCharacterStatChanges } from "./character-stat-delta";
import { defaultWindhawkEventScenario } from "./windhawk-events";
import { createOwnedRuneStatModel } from "./owned-rune-stat-model";
import type { CapturedRune, CharacterReview } from "./character-profile";
import type { Catalog, Target } from "./types";
import type { DivinityCatalog } from "./divinity-comparison";

const data = (name: string) =>
  JSON.parse(readFileSync(name === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${name}.json`, "utf8"));
function fixture(): OwnedRuneDpsRequest {
  const profile = data("local-character") as CharacterReview;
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
  return {
    profile,
    preset: profile.presets.find((p) => p.size === "Large")!,
    catalog,
    divinityCatalog: data("divinity-catalog") as DivinityCatalog,
    scenario: {
      target: catalog.targets.find((t) => t.id === "Phreeoni:160")!,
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
    },
    options: { pairs: 3, maxEvaluations: 8 },
  };
}
/** Synthetic fixture inventories are explicitly created in memory. They do not
 * add fake UIDs to the actual retained character file. */
function addFixturePiece(
  p: OwnedRuneDpsRequest,
  uid: string,
  attrId: number,
  rawValue: number,
  percentage = true,
) {
  const next = structuredClone(p.preset.runes.find((r) => r.slot === 1)!);
  next.uid = uid;
  next.attributes!.push({
    attrId,
    rawValue,
    displayValue: rawValue * (percentage ? 100 : 1),
    isPercentage: percentage,
    name: { en: `Test${attrId}`, th: `Test${attrId}` },
  });
  delete next.slot;
  p.profile.ownedRunes.push(next);
  p.profile.inventoryCounts.divinity++;
  return next;
}
function tuple(p: OwnedRuneDpsRequest, first?: CapturedRune) {
  return Array.from({ length: 8 }, (_, i) =>
    i === 0 && first ? first : p.preset.runes.find((r) => r.slot === i + 1)!,
  );
}
const component = (
  row: { componentDps: { id: string; meanDps: number }[] },
  id: string,
) => row.componentDps.find((r) => r.id === id)!.meanDps;
const noWait = async () => {};

describe("strict owned eight-slot total modeled DPS", () => {
  it("prunes only impossible grade/level or nonnegative label/light counts before damage search", () => {
    const p = fixture(),
      model = createOwnedRuneDpsModel(p);
    expect(model.scope.capturedInventoryCount).toBe(p.profile.ownedRunes.length);
    expect(model.scope.searchInventoryCount).toBe(17);
    expect(
      Object.values(model.scope.excludedByNecessaryCondition).reduce(
        (n, count) => n + count,
        0,
      ),
    ).toBe(p.profile.ownedRunes.length - model.scope.searchInventoryCount);
    expect(
      model.scope.excludedByNecessaryCondition["impossible-exact-label-counts"],
    ).toBeGreaterThan(0);
    for (const original of p.preset.runes)
      expect(model.searchOwned.some((r) => r.uid === original.uid)).toBe(true);
    // Unknown primary changes are intentionally kept for the strict scorer to
    // report, so static feasibility pruning is not a damage/crit shortlist.
    expect(model.searchOwned.some((r) => r.uid === "1040")).toBe(true);
    expect(
      model.project(
        tuple(
          p,
          p.profile.ownedRunes.find((r) => r.uid === "1040")!,
        ),
      ).supported,
    ).toBe(false);
  });
  it("enumerates a small legal fixture inventory by totalDPS rather than a critical-hit shortlist", async () => {
    const p = fixture();
    const dex = addFixturePiece(p, "900006", 5, 105, false);
    const crit = addFixturePiece(p, "900007", 22, 0.42);
    p.profile.ownedRunes = [...tuple(p), dex, crit].map((r) =>
      structuredClone(r),
    );
    p.profile.inventoryCounts.divinity = p.profile.ownedRunes.length;
    const hit = createOwnedRuneStatModel(
      p.preset,
      p.divinityCatalog,
      p.catalog,
      p.scenario,
    );
    const d = hit(tuple(p, dex)),
      c = hit(tuple(p, crit));
    if (!d.supported || !c.supported)
      throw Error("fixture unexpectedly unsupported");
    expect(c.criticalHit).toBeGreaterThan(d.criticalHit);
    const out = await searchOwnedRuneDps(p, { yieldControl: noWait });
    expect(out.search.status).toBe("exact");
    expect(out.search.counts.evaluations).toBe(3);
    expect(out.search.counts.unsupported).toBe(0);
    expect(out.top[0].uids[0]).toBe(dex.uid);
    expect(out.top[0].meanDps).toBeGreaterThan(
      out.top.find((row) => row.uids[0] === crit.uid)!.meanDps,
    );
    expect(out.work.simulations).toBe(9);
    expect(out.search.optimality).toBe(
      "within-supported-caller-scores-and-stated-scope",
    );
  });
  it("keeps the captured baseline at index100 and leaves every actual panel/inventory byte unchanged", async () => {
    const p = fixture(),
      before = JSON.stringify(p.profile);
    p.options!.lockedSlots = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = await searchOwnedRuneDps(p, { yieldControl: noWait });
    expect(out.search.status).toBe("exact");
    expect(out.baseline).toMatchObject({
      baselineIndex: 100,
      candidateIndex: 100,
      diffPercent: 0,
      stats: { patk: 1145015, dex: 13027 },
    });
    expect(out.baseline!.rawDelta).toEqual({});
    expect(out.top).toHaveLength(1);
    expect(out.coverage.status).toBe("partial");
    expect(out.scope.capturedInventoryCount).toBe(p.profile.ownedRunes.length);
    expect(out.scope.noEnchantOptimization).toBe(true);
    expect(out.work.simulations).toBe(3);
    expect(JSON.stringify(p.profile)).toBe(before);
    for (const id of [
      "normal",
      "bird",
      "wolf",
      "nature:blitz",
      "nature:assault",
      "nature:boomerang",
    ])
      expect(component(out.baseline!, id)).toBeGreaterThan(0);
    expect(out.seeds).toEqual([
      7,
      (7 + 2654435761) >>> 0,
      (7 + Math.imul(2, 2654435761)) >>> 0,
    ]);
  });
  it("scores each supported complete owned tuple by totalDPS, matching the source-panel DEX model", async () => {
    const p = fixture(),
      piece = addFixturePiece(p, "900001", 5, 105, false);
    const model = createOwnedRuneDpsModel(p);
    const baseline = model.evaluate(tuple(p)),
      candidate = model.evaluate(tuple(p, piece));
    expect(baseline.supported && candidate.supported).toBe(true);
    if (!baseline.supported || !candidate.supported)
      throw Error("fixture unexpectedly unsupported");
    const reference = await compareCharacterStatChanges(
      p.profile,
      p.preset,
      p.catalog,
      p.scenario,
      { ...emptyCharacterStatChanges(), flatDex: 105 },
      3,
    );
    expect(candidate.row.meanDps).toBe(reference.result.total!.dps.candidate);
    expect(baseline.row.meanDps).toBe(reference.result.total!.dps.baseline);
    expect(component(candidate.row, "nature:blitz")).toBeGreaterThan(
      component(baseline.row, "nature:blitz"),
    );
    expect(model.resultRow(candidate.row.uids)!.diffPercent).toBeGreaterThan(0);
  });
  it("scores simultaneous two-slot DEX and ATK% swaps including their cross term", async () => {
    const p = fixture(),
      dex = addFixturePiece(p, "900008", 5, 105, false);
    const atk = structuredClone(p.preset.runes.find((r) => r.slot === 2)!);
    atk.uid = "900009";
    atk.attributes!.push({
      attrId: 49,
      rawValue: 0.18,
      displayValue: 18,
      isPercentage: true,
      name: { en: "ATK%", th: "ATK%" },
    });
    delete atk.slot;
    p.profile.ownedRunes = [...tuple(p), dex, atk].map((r) =>
      structuredClone(r),
    );
    p.profile.inventoryCounts.divinity = 10;
    const out = await searchOwnedRuneDps(p, { yieldControl: noWait });
    expect(out.search.cartesianProduct).toBe(4n);
    expect(out.search.counts.evaluations).toBe(4);
    expect(out.top[0].uids.slice(0, 2)).toEqual([dex.uid, atk.uid]);
    const reference = await compareCharacterStatChanges(
      p.profile,
      p.preset,
      p.catalog,
      p.scenario,
      { ...emptyCharacterStatChanges(), flatDex: 105, atkPercentPoints: 18 },
      3,
    );
    expect(out.top[0].meanDps).toBe(reference.result.total!.dps.candidate);
    expect(out.top[0].stats.patk).toBe(reference.candidate.stats.patk);
  });
  it("does not transfer Neutral enhancement to nonNeutral arrows", () => {
    const p = fixture();
    p.scenario.attackElement = "Holy";
    const piece = addFixturePiece(p, "900002", 146, 0.23);
    const model = createOwnedRuneDpsModel(p),
      a = model.evaluate(tuple(p)),
      b = model.evaluate(tuple(p, piece));
    if (!a.supported || !b.supported)
      throw Error("fixture unexpectedly unsupported");
    expect(component(a.row, "normal")).toBe(component(b.row, "normal"));
    for (const id of [
      "bird",
      "wolf",
      "nature:blitz",
      "nature:assault",
      "nature:boomerang",
    ])
      expect(component(b.row, id)).toBeGreaterThan(component(a.row, id));
    expect(b.row.stats.elementEnhance).toBe(a.row.stats.elementEnhance);
    expect(b.row.stats.neutralEnhance - a.row.stats.neutralEnhance).toBe(23);
  });
  it("keeps Crit DMG off noncritical skills while independently honoring the bird-crit experiment", () => {
    const p = fixture(),
      piece = addFixturePiece(p, "900003", 22, 0.42);
    const model = createOwnedRuneDpsModel(p),
      a = model.evaluate(tuple(p)),
      b = model.evaluate(tuple(p, piece));
    if (!a.supported || !b.supported)
      throw Error("fixture unexpectedly unsupported");
    expect(component(b.row, "normal")).toBeGreaterThan(
      component(a.row, "normal"),
    );
    for (const id of [
      "bird",
      "wolf",
      "nature:blitz",
      "nature:assault",
      "nature:boomerang",
    ])
      expect(component(b.row, id)).toBe(component(a.row, id));
    p.scenario.animals.birdCanCrit = true;
    const critModel = createOwnedRuneDpsModel(p),
      ca = critModel.evaluate(tuple(p)),
      cb = critModel.evaluate(tuple(p, piece));
    if (!ca.supported || !cb.supported)
      throw Error("fixture unexpectedly unsupported");
    expect(component(cb.row, "nature:blitz")).toBeGreaterThan(
      component(ca.row, "nature:blitz"),
    );
    expect(component(cb.row, "wolf")).toBe(component(ca.row, "wolf"));
  });
  it("rejects every unmodeled changed attribute instead of silently scoring it as zero", () => {
    const p = fixture();
    const ids = [1, 4, 6, 14, 15, 16, 17, 32, 33, 40, 51, 121, 378, 999999];
    const pieces = ids.map((id, i) =>
      addFixturePiece(p, String(910000 + i), id, 1),
    );
    const model = createOwnedRuneDpsModel(p);
    for (const piece of pieces)
      expect(model.project(tuple(p, piece)).supported).toBe(false);
    expect(model.work.simulations).toBe(0);
  });
  it("rejects forged rows, wrong slots, duplicateUIDs, changed light/labels and grade/level", () => {
    const p = fixture(),
      model = createOwnedRuneDpsModel(p),
      runes = tuple(p);
    const forged = structuredClone(runes);
    forged[0].attributes![0].rawValue! += 1;
    expect(model.project(forged).supported).toBe(false);
    expect(
      model.project([runes[1], runes[0], ...runes.slice(2)]).supported,
    ).toBe(false);
    expect(
      model.project([runes[0], runes[0], ...runes.slice(2)]).supported,
    ).toBe(false);
    for (const mutation of [
      (r: CapturedRune) => {
        r.light = !r.light;
      },
      (r: CapturedRune) => {
        r.labels = [];
      },
      (r: CapturedRune) => {
        r.level = 0;
      },
    ]) {
      const changed = structuredClone(runes);
      mutation(changed[0]);
      expect(model.project(changed).supported).toBe(false);
    }
  });
  it("checks owned light/label/level changes even when their metadata is captured", () => {
    for (const mutate of [
      (r: CapturedRune) => {
        r.light = true;
      },
      (r: CapturedRune) => {
        r.labels = [];
      },
      (r: CapturedRune) => {
        r.level = 0;
      },
    ]) {
      const p = fixture(),
        piece = addFixturePiece(p, "900004", 22, 0);
      mutate(piece);
      expect(
        createOwnedRuneDpsModel(p).project(tuple(p, piece)).supported,
      ).toBe(false);
    }
  });
  it("requires proper raw-unit semantics for a changed supported stat", () => {
    const p = fixture(),
      piece = addFixturePiece(p, "900005", 22, 0.42, false);
    expect(createOwnedRuneDpsModel(p).project(tuple(p, piece))).toMatchObject({
      supported: false,
      reason: expect.stringContaining("หน่วย"),
    });
  });
  it("rejects source/version/count mismatches, non100%arrow scenarios and excessive work before any simulations", () => {
    const p = fixture();
    p.options!.pairs = 32;
    p.options!.maxEvaluations = 1024;
    expect(() => createOwnedRuneDpsModel(p)).toThrow(/packet budget/);
    p.options = { maxEvaluations: 1, pairs: 1 };
    p.scenario.effectiveCritChance = 99;
    expect(() => createOwnedRuneDpsModel(p)).toThrow(/100%/);
    p.scenario.effectiveCritChance = 100;
    p.divinityCatalog.baseline = "wrong";
    expect(() => createOwnedRuneDpsModel(p)).toThrow(/baseline/);
    p.divinityCatalog.baseline = p.profile.catalogBaseline;
    p.profile.inventoryCounts.divinity = p.profile.ownedRunes.length + 1;
    expect(() => createOwnedRuneDpsModel(p)).toThrow(/count/);
  });
  it("returns honest beam/budget results with exact eightUIDs and deterministic scores", async () => {
    const p = fixture();
    p.options = {
      maxEvaluations: 4,
      pairs: 1,
      beamWidth: 2,
      maxGeneratedCandidates: 32,
    };
    const out = await searchOwnedRuneDps(p, { yieldControl: noWait });
    const repeat = await searchOwnedRuneDps(p, { yieldControl: noWait });
    expect(out.search.algorithm).toBe("beam");
    expect(out.search.optimality).toBe("not-established");
    expect(out.search.exhaustive).toBe(false);
    expect(out.top.map((r) => [r.uids, r.meanDps])).toEqual(
      repeat.top.map((r) => [r.uids, r.meanDps]),
    );
    expect(out.search.counts.evaluations).toBeLessThanOrEqual(4);
    for (const row of out.top) {
      expect(row.uids).toHaveLength(8);
      expect(row.candidateIndex).toBeGreaterThanOrEqual(0);
    }
  });
  it("cooperatively cancels beforebaseline and between small searchchunks", async () => {
    const p = fixture();
    const immediate = await searchOwnedRuneDps(p, {
      cancelled: () => true,
      yieldControl: noWait,
    });
    expect(immediate.search.termination).toBe("cancelled");
    expect(immediate.work.simulations).toBe(0);
    expect(immediate.baseline).toBeNull();
    let cancelled = false;
    const partial = await searchOwnedRuneDps(p, {
      cancelled: () => cancelled,
      onProgress: (progress) => {
        if (progress.counts.supported) cancelled = true;
      },
      yieldControl: noWait,
    });
    expect(partial.search.termination).toBe("cancelled");
    expect(partial.baseline!.candidateIndex).toBe(100);
    expect(partial.work.simulations).toBe(3);
  });
});
