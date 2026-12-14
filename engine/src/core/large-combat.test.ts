import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Catalog as CoreCatalog, Target } from "./types";
import { BUFF, buildCatalog, simulate, type BuildInput, type CombatEffects } from "./engine-api";

// Per-hit regression against the Large-preset runs on Phreeoni Lv.160 (claude/training/runs,
// L4–L9, 24–25 Oct): Eagle Longbow, no Vesper / Mystic, pet off, Final P.DMG 395.51%.
// Every window starts at the first hit, so a 5 s simulation sits inside all selected windows.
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

// Panel re-read before L4 (24 Oct 16:35): captured Large panel with these changes.
const L4_PANEL = {
  ...baseline.baseStats,
  "P.ATK": 943_461,
  "Crit DMG Bonus": 912.4,
  "Final P.DMG Bonus": 395.51,
  "Bonus DMG to Brute": 120.5,
  "Bonus DMG to Demi-Human": 31.5,
  "Bonus DMG to Plant": 21.5,
  // Engine keys for the target's race / attribute (the UI projection maps them the same way).
  "Race: Brute": 120.5,
  "Element: Neutral": 14,
};
const large = (buffs: string[], combat: CombatEffects, extra: Partial<BuildInput> = {}): BuildInput => ({
  job: baseline.job,
  baseStats: L4_PANEL,
  gear: [],
  shadow: baseline.shadow.filter((s: { id: number }) => s.id !== 15000219), // DS II off (L6b–L9)
  skills: { ...baseline.skills, [PRECISION]: 0 },
  autoBar: Object.keys(baseline.skills).map(Number).filter((id) => id !== PRECISION),
  buffs,
  spirit: { id: "spooky-lamp", stars: 4 },
  attackRate: 5.25,
  panelIncludes: { wargRider: true },
  patkBucket: 6.6,
  combat,
  ...extra,
});
const perHit = (b: BuildInput, id: string, stacks: "full" | "zero") =>
  simulate(b, { targetId: "Phreeoni:160" }, { seconds: 5, stacks }, catalog).sources.find((s) => s.id === id)!.perHit;

const T: CombatEffects = { tender: true };
const F: CombatEffects = { flash: true };
const TF: CombatEffects = { tender: true, flash: true };
// [label, buffs, combat, source, marks, measured, run]
const CASES: [string, string[], CombatEffects, string, "full" | "zero", number, string][] = [
  ["normal · base", [], {}, "normal", "full", 1_242_849_121, "L4/L5/L7"],
  ["normal · Tender", [], T, "normal", "full", 1_514_969_313, "L4/L5/L7"],
  ["normal · Flash", [], F, "normal", "full", 1_978_055_876, "L4/L5/L7"],
  ["normal · Tender+Flash", [], TF, "normal", "full", 2_411_148_228, "L4/L5/L7"],
  ["normal · TS", [BUFF.trueSight], {}, "normal", "full", 1_696_338_781, "L4/L7"],
  ["normal · TS+Flash", [BUFF.trueSight], F, "normal", "full", 2_699_806_505, "L4/L7"],
  ["normal · TS+Spooky", [BUFF.trueSight, BUFF.spookyLamp], {}, "normal", "full", 2_120_423_508, "L4/L7"],
  ["normal · TS+Spooky+Flash", [BUFF.trueSight, BUFF.spookyLamp], F, "normal", "full", 3_374_758_388, "L4/L7"],
  ["normal · TS+Spooky+T+F", [BUFF.trueSight, BUFF.spookyLamp], TF, "normal", "full", 4_040_797_940, "L4/L7"],
  ["normal · Spooky+T+F (no TS)", [BUFF.spookyLamp], TF, "normal", "full", 3_100_047_759, "L5"],
  ["normal · no marks", [], {}, "normal", "zero", 887_749_418, "L8a/L8b"],
  ["normal · no marks + Improve", [BUFF.improveConcentration], {}, "normal", "zero", 1_233_419_209, "L9"],
  ["Faceworm · base", [], { faceworm: true, weaponRefine: 11 }, "set:faceworm", "zero", 205_957_872, "L8a/L8b"],
  ["Faceworm · TS", [BUFF.trueSight], { faceworm: true, weaponRefine: 11 }, "set:faceworm", "zero", 295_162_976, "L8a/L8b"],
  ["Faceworm · Tender+Flash", [], { ...TF, faceworm: true, weaponRefine: 11 }, "set:faceworm", "zero", 399_561_728, "L8a/L8b"],
  ["Elegy · TS+Spooky, 0 marks", [BUFF.trueSight, BUFF.spookyLamp], TF, "spirit:elegy", "zero", 69_234_880_477, "L4/L7"],
  ["Elegy · TS+Spooky, 5 marks", [BUFF.trueSight, BUFF.spookyLamp], TF, "spirit:elegy", "full", 86_543_602_644, "L4/L7"],
  ["Elegy · Spooky, 0 marks", [BUFF.spookyLamp], TF, "spirit:elegy", "zero", 50_797_678_049, "L5/L6"],
  ["Elegy · TS+Spooky+Improve, 0 marks", [BUFF.trueSight, BUFF.spookyLamp, BUFF.improveConcentration], TF, "spirit:elegy", "zero", 96_193_393_166, "L9"],
];

describe("Large preset vs Phreeoni: engine per-hit = training-ground per-hit (L4–L9)", () => {
  const table = CASES.map(([label, buffs, combat, id, stacks, measured, run]) => {
    const engine = perHit(large(buffs, combat), id, stacks);
    return { label, run, measured, engine: Math.round(engine), ratio: +(engine / measured).toFixed(5) };
  });
  it.each(table)("$label ($run): engine / measured = $ratio", ({ ratio }) => {
    // The remaining spread is the P.DMG term and panel rounding (≤ 0.3%).
    expect(Math.abs(ratio - 1)).toBeLessThan(0.003);
  });
  it("prints the table", () => {
    console.table(table);
    expect(table.length).toBe(CASES.length);
  });
  it("Precision copies the arrow coefficient and keeps 3 arrows per attack", () => {
    const b = large([BUFF.trueSight, BUFF.spookyLamp, "precision"], TF, {
      skills: { ...baseline.skills, [PRECISION]: 10 },
      autoBar: Object.keys({ ...baseline.skills, [PRECISION]: 10 }).map(Number),
    });
    // L7 6.5–8.5 s: a 3-arrow row of 29,080,043,484 (Nian off at that time).
    const arrow = perHit(b, "precision", "full");
    expect(Math.abs((3 * arrow) / 29_080_043_484 - 1)).toBeLessThan(0.003);
  });
});
