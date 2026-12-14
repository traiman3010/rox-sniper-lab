import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Catalog as CoreCatalog, Target } from "./types";
import {
  BUFF,
  SHADOW,
  SKILL,
  buildCatalog,
  compare,
  hitContext,
  hitLevels,
  resolveStats,
  simulate,
  type BuildInput,
} from "./engine-api";
import { HIT_CAP, finalPdmgFactor, hitTable, markMultiplier } from "./measured";

// Regression against training-ground runs 2026-10-20/21 (claude/training/runs).
// Expected values are the in-game per-hit numbers; see training/LAB-FIXES.md.
const read = (name: string) => JSON.parse(readFileSync(`../data/${name}.json`, "utf8"));
const core = {
  equipment: [],
  cards: [],
  skills: read("skills"),
  targets: read("monsters").map((t: Target) => ({ ...t, id: `${t.name}:${t.level}` })),
  enchants: [],
  elements: read("elements"),
  audit: { cases: [] },
  meta: { version: "test" },
  mechanics: read("skill-mechanics"),
} as unknown as CoreCatalog;
const catalog = buildCatalog(core);
const DUMMY = "Wooden Dummy (L):50";
const PHREEONI = "Phreeoni:160";

// Bare preset panel (training/stats-bare.md + new falcon, 20 Oct).
const PANEL = {
  "P.ATK": 8384,
  DEX: 514,
  INT: 296,
  ASPD: 1691,
  "Final ASPD": 105,
  "Crit DMG Bonus": 390,
  "P.DMG Bonus": 5416,
  "Final P.DMG Bonus": 114,
  "Final Damage Bonus": 42,
  "Neutral Enhance": 144.6,
  "Bonus DMG to Large": 133.8,
  "Race: Undead": 14,
  "Race: Brute": 25.5,
  "Element: Neutral": 14,
};
const C2: BuildInput = {
  job: 1513,
  baseStats: PANEL,
  gear: [],
  shadow: [],
  skills: {
    [SKILL.owlsEye]: 10,
    [SKILL.falconry]: 10,
    [SKILL.hawkMastery]: 10,
    [SKILL.blitz]: 10,
    [SKILL.falconAssault]: 10,
  },
  buffs: [BUFF.beetleKing],
};
const withSkills = (b: BuildInput, skills: Record<string, number>, extra: Partial<BuildInput> = {}) => ({
  ...b,
  skills: { ...b.skills, ...skills },
  ...extra,
});
const H1 = withSkills(C2, {
  [SKILL.wargRider]: 10,
  [SKILL.prowlingWolf]: 10,
  [SKILL.wolfFang]: 10,
  [SKILL.aceTamer]: 10,
  [SKILL.natureFriendly]: 10,
  [SKILL.boomerang]: 10,
});
const DS1 = withSkills(H1, { [SKILL.doubleStrafe]: 7 }, { buffs: [] }); // P.DMG 5416
const DS2 = withSkills(H1, { [SKILL.doubleStrafe]: 1 });
const DS3 = { ...H1, shadow: [{ id: SHADOW.doubleStrafeII, level: 7 }] };
const FS1 = withSkills(DS3, { [SKILL.focusedShot]: 5 }, {
  shadow: [
    { id: SHADOW.doubleStrafeII, level: 7 },
    { id: SHADOW.focusedShotII, level: 5 },
  ],
});
const P1 = withSkills(FS1, { [SKILL.precision]: 10 });

function hits(build: BuildInput, targetId = DUMMY, mark = 1) {
  const option = catalog.targets.find((t) => t.id === targetId)!;
  const ctx = hitContext(resolveStats(build, catalog), option, catalog);
  return hitTable(ctx.panel, ctx.target, hitLevels(build, catalog), mark);
}
const MARK = markMultiplier(5);
// ±20, or 1e-5 relative on large hits: the panel shows % to 2 decimals, so
// the in-game multiplier is known only to ~5e-6 (game reads 7-22 higher).
const near = (actual: number, expected: number, tol = Math.max(20, expected * 1e-5)) =>
  expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(tol);

describe("measured formulas vs training runs", () => {
  it("resolves panel P.ATK / P.DMG like the game", () => {
    expect(resolveStats(C2, catalog).panel["P.ATK"]).toBe(8384);
    expect(resolveStats(C2, catalog).panel["P.DMG Bonus"]).toBe(7336);
    expect(resolveStats(H1, catalog).panel["P.ATK"]).toBe(12576);
    // True Sight +50% is additive with Warg Rider +50%.
    expect(resolveStats({ ...H1, buffs: [BUFF.trueSight] }, catalog).panel["P.ATK"]).toBe(16768);
  });

  it("C2: normal, Owl's Eye, falcon (no Ace)", () => {
    const h = hits(C2);
    near(h.normal, 807_463);
    near(h.owl, 2_126_463);
    // Falcon rows: the game is a few dozen higher/lower than the exact
    // formula (B is not an integer). Tolerance is 1e-4 relative (±20/hit target missed).
    near(h.bird, 779_157, 80);
    near(3 * h.blitzHit, 4_178_256, 420);
    near(3 * h.blitzHit * 1.3, 5_431_732, 545);
    near(3 * h.faHit, 7_859_560, 790);
    near(3 * h.faHit * 1.3, 10_217_427, 1025);
  });

  it("H1: Warg Rider P.ATK, Owl, wolf", () => {
    const h = hits(H1);
    near(h.normal, 1_137_213);
    near(h.owl, 3_115_712);
    near(h.wolfA, 8_473_386);
    near(h.wolfB, 8_473_386 * 1.0196, 200);
  });

  it("DS1/DS2: active Double Strafe is non-crit x1.116", () => {
    near(hits(DS1).normal, 1_098_487);
    near(hits(DS1).dsActive, 806_262);
    near(hits(DS2).dsActive, 605_971);
  });

  it("DS3: shadow Double Strafe II Lv7 crit", () => {
    near(hits(DS3).dsShadow, 2_350_021);
  });

  it("FS1: Focused Shot active, FS II 375%+800, marks x1.40", () => {
    const h = hits(FS1);
    near(h.fsActive, 1_298_281);
    near(h.fsShadow, 3_920_579);
    const m = hits(FS1, DUMMY, MARK);
    near(m.fsShadow, 5_488_811);
    near(m.normal, 1_592_099);
    near(m.owl, 4_361_998);
  });

  it("TS1-bar-asis: True Sight +20% and marks share one additive bucket", () => {
    // TS1-bar-asis r1 (23 Oct), Test preset = FS1 panel, normal crit on the dummy.
    const option = catalog.targets.find((t) => t.id === DUMMY)!;
    const ts = { ...FS1, buffs: [...FS1.buffs, BUFF.trueSight] };
    const ctx = hitContext(resolveStats(ts, catalog), option, catalog, { dmgMult: 1.2 });
    const normal = (k: number) => hitTable(ctx.panel, ctx.target, hitLevels(ts, catalog), markMultiplier(k, 0.2)).normal;
    near(hits(FS1, DUMMY, MARK).normal, 1_592_099, 25);
    near(normal(0), 2_166_202, 25);
    near(normal(1), 2_310_615, 25);
    near(normal(3), 2_599_443, 25);
    near(normal(5), 2_888_270, 25);
    expect(markMultiplier(5)).toBeCloseTo(1.4, 12);
  });

  // SP1/SP2 (24 Oct, Test preset, Wooden Dummy (L)). The gear changed after TS1 (HP 692,820 ->
  // 980,820; normal 1,592,099 -> 1,537,883), and the run files hold no panel, so the FS1 fixture
  // cannot give the new absolute values: these tests check the measured ratios instead.
  const SP = {
    none: 1_537_883, spooky: 1_977_279, ts: 2_826_309, tsSpooky: 3_532_886,
    elegySpooky0: 55_550_914, elegySpooky5: 71_422_598, elegyTsSpooky0: 106_235_870, elegyTsSpooky5: 132_794_837,
  };
  const spSim = (b: BuildInput, buffs: string[], stacks: "full" | "zero") =>
    simulate({ ...b, buffs: [...b.buffs, ...buffs], spirit: { id: "spooky-lamp", stars: 4 } }, { targetId: DUMMY }, { seconds: 5, stacks }, catalog);
  const per = (b: BuildInput, buffs: string[], id = "normal", stacks: "full" | "zero" = "full") =>
    spSim(b, buffs, stacks).sources.find((s) => s.id === id)!.perHit;
  const ratio = (a: number, b: number, expected: number, tol = 1e-5) =>
    expect(Math.abs(a / b - expected), `${a / b} vs ${expected}`).toBeLessThanOrEqual(tol);

  it("SP1/SP2: Spooky +40% adds into the mark / True Sight pool (1 + 0.08·marks + 0.2 + 0.4)", () => {
    const none = per(FS1, []);
    near(none, 1_592_099, 25);
    ratio(per(FS1, [BUFF.spookyLamp]), none, SP.spooky / SP.none); // 1.8 / 1.4
    ratio(per(FS1, [BUFF.trueSight, BUFF.spookyLamp]), per(FS1, [BUFF.trueSight]), SP.tsSpooky / SP.ts); // 2.0 / 1.6
    expect(SP.spooky / SP.none).toBeCloseTo(1.8 / 1.4, 5);
    expect(SP.tsSpooky / SP.ts).toBeCloseTo(2.0 / 1.6, 5);
    // Without marks the pool is 1 + 0.4 against 1.
    ratio(per(FS1, [BUFF.spookyLamp], "normal", "zero"), per(FS1, [], "normal", "zero"), 1.4);
  });

  // Panel that reproduces all three SP ratios (TS normal ×1.60807, TS Elegy ×1.67335, Elegy/normal
  // 36.122): Crit DMG 392.13%, P.DMG/P.ATK 0.421 with True Sight P.ATK ×4/3. Inferred, not read.
  const SP_PANEL = withSkills(FS1, {}, { baseStats: { ...PANEL, "Crit DMG Bonus": 392.13, "P.DMG Bonus": 5295 - 1920 } });
  it("SP1/SP2: Elegy 9602101 = floor(CritDMG × 40 × P.ATK) × M_normal × pool, 6 ticks per cast", () => {
    const n = per(SP_PANEL, [BUFF.spookyLamp]),
      nTs = per(SP_PANEL, [BUFF.trueSight, BUFF.spookyLamp]);
    ratio(nTs, n, SP.tsSpooky / SP.spooky, 1e-3);
    const e5 = per(SP_PANEL, [BUFF.spookyLamp], "spirit:elegy"),
      eTs5 = per(SP_PANEL, [BUFF.trueSight, BUFF.spookyLamp], "spirit:elegy");
    ratio(e5, n, SP.elegySpooky5 / SP.spooky, 1e-3 * 36); // 36.122
    ratio(eTs5, nTs, SP.elegyTsSpooky5 / SP.tsSpooky, 1e-3 * 38); // 37.588
    // Elegy rides the same pool: marks 0 -> 5 is 1.4 -> 1.8 and 1.6 -> 2.0, as measured.
    ratio(per(SP_PANEL, [BUFF.spookyLamp], "spirit:elegy", "zero"), e5, SP.elegySpooky0 / SP.elegySpooky5);
    ratio(per(SP_PANEL, [BUFF.trueSight, BUFF.spookyLamp], "spirit:elegy", "zero"), eTs5, SP.elegyTsSpooky0 / SP.elegyTsSpooky5);
    const r = spSim(SP_PANEL, [BUFF.spookyLamp], "full").sources.find((s) => s.id === "spirit:elegy")!;
    expect(r.hits).toBe(5); // ticks at 0-4 s inside a 5 s run
    expect(r.critical).toBe(true);
    expect(r.perHit).toBeLessThan(HIT_CAP);
  });

  it("P1: Precision arrow 240%", () => {
    const h = hits(P1);
    near(h.precision, 2_522_131);
    near(hits(P1, DUMMY, MARK).precision, 3_530_984);
  });

  it("D2: Phreeoni Lv.160 = dummy x0.145689", () => {
    const dummy = hits(FS1, DUMMY, MARK).normal;
    const boss = hits(FS1, PHREEONI, MARK).normal;
    near(boss, 231_951);
    expect(boss / dummy).toBeCloseTo(0.145689, 5);
    expect(finalPdmgFactor(1.14, 3.671)).toBeCloseTo(0.28321, 5);
  });
});

describe("engine-api simulate/compare", () => {
  const opts = { seconds: 60, stacks: "timeline" as const };

  it("returns contract rows with verified labels", () => {
    const r = simulate(P1, { targetId: DUMMY }, opts, catalog);
    const ids = r.sources.map((s) => s.id);
    for (const id of ["normal", "owl", "precision", "skill:focused-shot", "bird:falconry", "wolf", "wolf:bleed", `shadow:${SHADOW.focusedShotII}`])
      expect(ids).toContain(id);
    expect(r.sources.every((s) => s.perHit <= HIT_CAP + 1)).toBe(true);
    expect(r.total).toBeCloseTo(r.sources.reduce((n, s) => n + s.total, 0), 0);
    expect(r.sources.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1, 6);
    expect(r.sources.find((s) => s.id === "normal")!.verified).toBe("exact");
  });

  it("drops bleed against bosses and scales every source", () => {
    const boss = simulate(H1, { targetId: PHREEONI }, opts, catalog);
    expect(boss.sources.some((s) => s.id === "wolf:bleed")).toBe(false);
    const dummy = simulate(H1, { targetId: DUMMY }, opts, catalog);
    const n = (r: typeof boss) => r.sources.find((s) => s.id === "normal")!.perHit;
    expect(n(boss) / n(dummy)).toBeCloseTo(0.145689, 4);
  });

  it("compare reports per-hit change of one swap", () => {
    const c = compare(C2, { ...C2, buffs: [] }, { targetId: DUMMY }, opts, catalog);
    const normal = c.perHitChange.find((x) => x.id === "normal")!;
    near(normal.a, 807_463);
    expect(normal.pct).toBeLessThan(0);
  });
});
