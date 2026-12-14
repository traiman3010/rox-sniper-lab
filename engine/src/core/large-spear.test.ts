import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Catalog as CoreCatalog, Target } from "./types";
import { BUFF, buildCatalog, simulate, type BuildInput, type CombatEffects } from "./engine-api";
import { eternalChaosBase, eternalChaosPoints, eternalChaosShadowPoints } from "./buff-model";

// Per-hit regression against run L10 (claude/training/runs, 7 Nov 2026): Large preset on Phreeoni Lv.160,
// pet off, Spear of Eternity lit, Reaper's Scythe not lit, Mystic Longbow II, 3 Vesper III pieces.
// Panel: staged snapshot 20261107T030109328931Z (test input only; it is not the web base).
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
// Frozen 22 Oct baseline (the live preview-catalog changes on every sync).
const baseline = JSON.parse(readFileSync("research/fixtures/preview-baseline-20261022.json", "utf8")).build;
const PRECISION = 1512009;

const L10_PANEL = {
  ...baseline.baseStats,
  INT: 743,
  DEX: 15503,
  "P.ATK": 1_219_297,
  "M.ATK": 6518,
  "Crit DMG Bonus": 583.6799621582031,
  "Final P.DMG Bonus": 538.8700008392334,
  "Final Damage Bonus": 41.999998688697815,
  "Neutral Enhance": 417.10963249206543,
  "Bonus DMG to Large": 364.79997634887695,
  "Final P.PEN": 29.249998927116394,
  "P.DMG Bonus": 18016,
  "P.DMG Bonus Percentage": 0,
  "Race: Brute": 116.49999618530273,
  "Element: Neutral": 14.000000059604645,
};
const STACKS: CombatEffects = { vesper: true, vesperLevel: 3, mystic: true, mysticLevel: 2 };
const large = (buffs: string[], combat: CombatEffects): BuildInput => ({
  job: baseline.job,
  baseStats: L10_PANEL,
  gear: [],
  shadow: baseline.shadow,
  skills: { ...baseline.skills, [PRECISION]: 0 },
  autoBar: Object.keys(baseline.skills).map(Number).filter((id) => id !== PRECISION),
  buffs,
  spirit: { id: "spooky-lamp", stars: 4 },
  attackRate: 5.25,
  panelIncludes: { wargRider: true },
  patkBucket: 6.6,
  combat,
});
const perHit = (b: BuildInput, id: string, stacks: "full" | "zero") =>
  simulate(b, { targetId: "Phreeoni:160" }, { seconds: 5, stacks }, catalog).sources.find((s) => s.id === id)!.perHit;

const MEASURED_BASE = 4_595_925_696; // t 31.75–37.75 and 71.55–77.95, 71 hits, no timed effect up
const MEASURED_SPEAR = 8_456_502_976; // t 30.55–31.55 and 58.75–59.25

describe("L10: why the plain panel formula read ×2.974 low", () => {
  const improve = [BUFF.improveConcentration];
  const ladder: [string, string[], CombatEffects, "full" | "zero"][] = [
    ["panel only", [], {}, "zero"],
    ["+ Focused marks", [], {}, "full"],
    ["+ Vesper III 5 stacks", [], { vesper: true, vesperLevel: 3 }, "full"],
    ["+ Mystic II 30 stacks", [], STACKS, "full"],
    ["+ Improve (RED −50)", improve, STACKS, "full"],
  ];
  const rows = ladder.map(([step, buffs, combat, marks]) => {
    const engine = perHit(large(buffs, combat), "normal", marks);
    return { step, engine: Math.round(engine), measuredOverEngine: +(MEASURED_BASE / engine).toFixed(5) };
  });
  it("prints the ladder", () => {
    console.table(rows);
    expect(rows[0].engine).toBeLessThan(rows[rows.length - 1].engine);
  });
  it("the panel-only hit matches the old 1,545,513,207 reading", () => {
    expect(Math.abs(rows[0].engine / 1_545_513_207 - 1)).toBeLessThan(1e-6);
  });
  it("marks + Vesper + Mystic + Improve reach the measured baseline hit within 0.5%", () => {
    expect(Math.abs(rows[4].measuredOverEngine - 1)).toBeLessThan(0.005);
  });
});

describe("L10: other measured states on the same panel", () => {
  const improve = [BUFF.improveConcentration];
  const T: CombatEffects = { ...STACKS, tender: true };
  const X: CombatEffects = { ...STACKS, spear: true };
  const TS = BUFF.trueSight, SP = BUFF.spookyLamp;
  // [label, buffs, combat, measured, window]
  const CASES: [string, string[], CombatEffects, number, string][] = [
    ["base", improve, STACKS, 4_595_925_696, "31.75–37.75"],
    ["Spear", improve, X, 8_456_502_976, "30.55–31.55"],
    ["Tender + Spear", improve, { ...T, spear: true }, 11_347_416_768, "27.60–30.40"],
    ["TS", [...improve, TS], STACKS, 6_556_497_847, "12.00–12.70"],
    ["TS + Spear", [...improve, TS], X, 12_063_955_895, "12.90–17.75"],
    ["TS + Spooky", [...improve, TS, SP], STACKS, 8_195_622_822, "10.45–11.75"],
    ["TS + Spooky + Tender", [...improve, TS, SP], T, 10_588_660_134, "8.95–10.25"],
    ["Array + Tender + Spear", [...improve, BUFF.elementalArrowArray], { ...T, spear: true }, 12_968_476_087, "25.80–27.40"],
  ];
  const rows = CASES.map(([state, buffs, combat, measured, window]) => {
    const engine = perHit(large(buffs, combat), "normal", "full");
    return { state, window, measured, engine: Math.round(engine), ratio: +(engine / measured).toFixed(5) };
  });
  it("prints the table", () => {
    console.table(rows);
    expect(rows.length).toBe(CASES.length);
  });
  it.each(rows)("$state ($window): engine / measured = $ratio", ({ ratio }) => {
    expect(Math.abs(ratio - 1)).toBeLessThan(0.01);
  });
});

describe("L10: Arrow Array joins the additive pool", () => {
  it("measured Array step is 1.6 / 1.4 = 8/7 with 5 marks (t 27.60, Array off)", () => {
    expect(12_968_476_087 / 11_347_416_768).toBeCloseTo(8 / 7, 4);
  });
});

describe("Eternal Chaos (owner screenshots, 8 Nov)", () => {
  it("one total level T reproduces both in-game buffs at caster INT 11714", () => {
    const M = (T: number) => eternalChaosPoints(11714, T);
    const P = (T: number) => M(T) + eternalChaosShadowPoints(4, T);
    expect(M(17)).toBeCloseTo(202.57, 2); // first screenshot
    expect(P(17)).toBeCloseTo(233.17, 2);
    expect(M(20)).toBeCloseTo(210.57, 2); // second screenshot ("new number")
    expect(P(20)).toBeCloseTo(246.57, 2);
    expect([eternalChaosBase(15), eternalChaosBase(17), eternalChaosBase(20)]).toEqual([58, 62, 70]); // owner 58, tooltip 70
  });
});

describe("Eternal Chaos on the L10 baseline (unmeasured on Wind Hawk)", () => {
  const improve = [BUFF.improveConcentration];
  const hit = (combat: CombatEffects) => perHit(large(improve, { ...STACKS, ...combat }), "normal", "full");
  it("adds Final P.DMG points before the boss RED (defaults: total 20, Shadow Lv.4)", () => {
    const off = hit({});
    const both0 = hit({ eternalChaos: true, eternalChaosShadow: true });
    const both1000 = hit({ eternalChaos: true, eternalChaosStat: 1000, eternalChaosShadow: true });
    const both11714 = hit({ eternalChaos: true, eternalChaosStat: 11714, eternalChaosShadow: true });
    const net = 1 + (5.388700008392334 - 3.171); // L10 with Improve
    expect(hit({ eternalChaos: true }) / off).toBeCloseTo((net + 0.7) / net, 6);
    expect(hit({ eternalChaosShadow: true }) / off).toBeCloseTo((net + 0.36) / net, 6);
    expect(both11714 / off).toBeCloseTo((net + 2.465680) / net, 5); // the in-game 246.57
    const row = (v: number) => ({ hit: Math.round(v), x: +(v / off).toFixed(4) });
    console.log(JSON.stringify({ off: row(off), both0: row(both0), both1000: row(both1000), both11714: row(both11714) }));
  });
});

describe("L10: Spear of Eternity is a separate ×1.84", () => {
  const improve = [BUFF.improveConcentration];
  it("measured ratio is exactly 1.84", () => {
    expect(MEASURED_SPEAR / MEASURED_BASE).toBeCloseTo(1.84, 5);
  });
  it("a window opening at t = 0 multiplies normals and Elegy by 1.84", () => {
    const off = large([...improve, BUFF.spookyLamp], STACKS);
    const on = large([...improve, BUFF.spookyLamp], { ...STACKS, spear: true });
    expect(perHit(on, "normal", "full") / perHit(off, "normal", "full")).toBeCloseTo(1.84, 5);
    // L10 Elegy: 366,655 → 674,646 M at the 41.15 s window start.
    expect(perHit(on, "spirit:elegy", "full") / perHit(off, "spirit:elegy", "full")).toBeCloseTo(1.84, 5);
  });
  it("does not share the Final DMG pool with slot 8 Flash", () => {
    const flash = large(improve, { ...STACKS, flash: true });
    const both = large(improve, { ...STACKS, flash: true, spear: true });
    expect(perHit(both, "normal", "full") / perHit(flash, "normal", "full")).toBeCloseTo(1.84, 5);
  });
  it("reports uptime 6 s in every ~13 s over a 78 s fight", () => {
    const r = simulate(large(improve, { ...STACKS, spear: true }), { targetId: "Phreeoni:160" }, { seconds: 78, stacks: "full" }, catalog);
    expect(r.buffs?.find((b) => b.id === "combat:spear")?.uptime).toBeCloseTo(6 / 13, 5);
  });
  it("off by default: no combat flag means no Spear", () => {
    const r = simulate(large(improve, STACKS), { targetId: "Phreeoni:160" }, { seconds: 5, stacks: "full" }, catalog);
    expect(r.buffs?.some((b) => b.id === "combat:spear")).toBe(false);
  });
});
