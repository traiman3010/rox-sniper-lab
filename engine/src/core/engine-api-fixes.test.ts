import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Catalog as CoreCatalog, Target } from "./types";
import {
  ATTACK_RATE_CAP,
  BUFF,
  PRESET_ATTACK_RATE,
  SHADOW,
  SKILL,
  buildCatalog,
  compare,
  hitContext,
  hitLevels,
  resolveStats,
  simulate,
  spookyStar,
  type BuildInput,
  type SimResult,
} from "./engine-api";
import { ACE_TIERS, HAWK_ACTIVE, HAWK_ACTIVE_SHARE, HIT_CAP, hitTable } from "./measured";

// Engine fixes of 22 Oct 2026 (sniper-lab/docs/DECISIONS.md). Same bare fixture
// as measured.test.ts; the regression values there are untouched.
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
const H1: BuildInput = {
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
    [SKILL.wargRider]: 10,
    [SKILL.prowlingWolf]: 10,
    [SKILL.wolfFang]: 10,
    [SKILL.aceTamer]: 10,
    [SKILL.natureFriendly]: 10,
    [SKILL.boomerang]: 10,
  },
  buffs: [],
};
const opts = { seconds: 60, stacks: "timeline" as const };
const row = (r: SimResult, id: string) => r.sources.find((s) => s.id === id);
const sim = (b: BuildInput, target = PHREEONI) => simulate(b, { targetId: target }, opts, catalog);

describe("1. attack rate input", () => {
  it("bare fixtures keep the measured 3.38/s; presets default to 5.25/s", () => {
    const bare = sim(H1);
    expect(bare.attackRate).toEqual({ requested: 3.38, effective: 3.38, capped: false, source: "default" });
    expect(row(bare, "normal")!.hits).toBe(203); // ceil(60 x 3.38)
    const preset = sim({ ...H1, attackRate: PRESET_ATTACK_RATE });
    expect(PRESET_ATTACK_RATE).toBe(5.25);
    expect(row(preset, "normal")!.hits).toBe(315);
    expect(preset.notes.some((n) => n.includes("5.25"))).toBe(true);
  });
  it("caps at 6/s and reports a no-effect gain above the cap", () => {
    const r = sim({ ...H1, attackRate: 7.5 });
    expect(r.attackRate.effective).toBe(ATTACK_RATE_CAP);
    expect(r.attackRate.capped).toBe(true);
    expect(row(r, "normal")!.hits).toBe(360);
    const c = compare({ ...H1, attackRate: 6 }, { ...H1, attackRate: 7 }, { targetId: PHREEONI }, opts, catalog);
    expect(c.aspdNoEffect).toBe(true);
    expect(c.totalChangePct).toBe(0);
    expect(c.notes.join()).toContain("ไม่มีผล");
    const aspd = compare(
      { ...H1, attackRate: 6 },
      { ...H1, attackRate: 6, baseStats: { ...PANEL, ASPD: 2500 } },
      { targetId: PHREEONI },
      opts,
      catalog,
    );
    expect(aspd.aspdNoEffect).toBe(true);
  });
  it("below the cap an ASPD panel change is flagged as not converted, not as no effect", () => {
    const c = compare(
      { ...H1, attackRate: 5.25 },
      { ...H1, attackRate: 5.25, baseStats: { ...PANEL, ASPD: 2500 } },
      { targetId: PHREEONI },
      opts,
      catalog,
    );
    expect(c.aspdNoEffect).toBe(false);
    expect(c.notes.join()).toContain("ยังไม่แปลง");
  });
});

describe("2. no per-hit cap except the Warg Bite bleed (L1, 24 Oct)", () => {
  // Large-like panel: L1 measured hits up to 561.6B, far above 12,499,999,744.
  const BIG: BuildInput = {
    ...H1,
    attackRate: 5.25,
    baseStats: { ...PANEL, "P.ATK": 1_073_582, DEX: 12_469, INT: 611, "Crit DMG Bonus": 1241, "Final P.DMG Bonus": 578.55, "Bonus DMG to Large": 338.8, "Neutral Enhance": 443.1 },
  };
  const table = (b: BuildInput, target = PHREEONI) => {
    const option = catalog.targets.find((t) => t.id === target)!;
    const ctx = hitContext(resolveStats(b, catalog), option, catalog);
    return hitTable(ctx.panel, ctx.target, hitLevels(b, catalog));
  };
  it("hits above 12.5B are not clamped", () => {
    const huge = { ...BIG, baseStats: { ...BIG.baseStats, DEX: 40_000, "Crit DMG Bonus": 3000 } };
    const r = sim(huge);
    expect(r.sources.some((s) => s.perHit > HIT_CAP)).toBe(true);
    expect(r.sources.every((s) => s.cappedShare === 0)).toBe(true);
    expect(table(huge).faHit).toBeGreaterThan(HIT_CAP);
  });
  it("Falcon Assault: 3 hits per cast; Ace and Hawk ×1.30 multiply the full hit", () => {
    const h = table(H1).faHit;
    const expected = [
      [HAWK_ACTIVE, HAWK_ACTIVE_SHARE],
      [1, 1 - HAWK_ACTIVE_SHARE],
    ].reduce((n, [hm, hw]) => n + ACE_TIERS.reduce((k, [am, aw]) => k + hw * aw * h * hm * am, 0), 0);
    const fa = row(sim(H1), "bird:assault-active")!;
    expect(fa.hits).toBe(6); // casts at 0 s and 40 s
    expect(fa.perHit / expected).toBeCloseTo(1, 12);
  });
  it("the bleed tick is still booked at the cap on the dummy", () => {
    expect(row(sim(H1, DUMMY), "wolf:bleed")!.perHit).toBeCloseTo(HIT_CAP, 0);
  });
});

describe("3. panelIncludes flags", () => {
  it("wargRider: the captured panel is not multiplied again (replaces the UI's /1.5)", () => {
    const included = { ...H1, baseStats: { ...PANEL, "P.ATK": 12_576 }, panelIncludes: { wargRider: true } };
    expect(resolveStats(included, catalog).panel["P.ATK"]).toBe(12_576);
    // True Sight lands in the same bucket: 12576 x (1.5 + 0.5) / 1.5.
    expect(resolveStats({ ...included, buffs: [BUFF.trueSight] }, catalog).panel["P.ATK"]).toBe(16_768);
    expect(resolveStats({ ...H1, buffs: [BUFF.trueSight] }, catalog).panel["P.ATK"]).toBe(16_768);
  });
  it("patkBucket scales added P.ATK% by (bucket + pct) / bucket", () => {
    const b = { ...H1, baseStats: { ...PANEL, "P.ATK": 1_000_000 }, panelIncludes: { wargRider: true }, patkBucket: 8, buffs: [BUFF.trueSight] };
    expect(resolveStats(b, catalog).panel["P.ATK"]).toBeCloseTo(1_062_500, 6);
  });
  it("trueSight: a panel captured with True Sight up is not boosted twice", () => {
    const up = resolveStats({ ...H1, buffs: [BUFF.trueSight] }, catalog).panel;
    const captured = { ...H1, baseStats: { ...PANEL, ...up }, panelIncludes: { wargRider: true, trueSight: true } };
    const again = resolveStats({ ...captured, buffs: [BUFF.trueSight] }, catalog).panel;
    expect(again["P.ATK"]).toBeCloseTo(up["P.ATK"], 9);
    expect(again["Crit DMG Bonus"]).toBeCloseTo(up["Crit DMG Bonus"], 9);
    expect(resolveStats(captured, catalog).panel["P.ATK"]).toBeCloseTo(12_576, 6);
  });
  it("beetleKing: the card in gear is not added when the panel has it", () => {
    const b = { ...H1, buffs: [BUFF.beetleKing], panelIncludes: { beetleKing: true } };
    expect(resolveStats(b, catalog).panel["P.DMG Bonus"]).toBe(5416);
  });
});

describe("4. learned levels vs auto bar", () => {
  it("Falcon Assault learned only for Nature: no manual casts, Nature FA kept", () => {
    const bar = [SKILL.boomerang];
    const r = sim({ ...H1, autoBar: bar });
    expect(row(r, "bird:assault-active")).toBeUndefined();
    expect(row(r, "bird:assault")!.hits).toBeGreaterThan(0);
    expect(row(r, "bird:boomerang")!.hits).toBeGreaterThan(0);
    expect(row(sim(H1), "bird:assault-active")!.hits).toBe(6); // legacy: learned = cast
  });
  it("Precision follows the bar, not the learned level", () => {
    const b = { ...H1, skills: { ...H1.skills, [SKILL.precision]: 10 } };
    expect(row(sim(b), "precision")).toBeDefined();
    expect(row(sim({ ...b, autoBar: [] }), "precision")).toBeUndefined();
  });
});

describe("5. all selected shadow nodes", () => {
  const LARGE_SHADOW = [
    { id: SHADOW.doubleStrafeII, level: 7 },
    { id: SHADOW.focusedShotII, level: 5 },
    { id: SHADOW.wildAwakeningII, level: 4 },
    { id: SHADOW.prowlingWolf, level: 5 },
    { id: SHADOW.aceTamer, level: 4 },
    { id: SHADOW.natureFriendlyI, level: 3 },
  ];
  it("reports a status for every node and labels untested ones approx", () => {
    const r = sim({ ...H1, shadow: [...LARGE_SHADOW, { id: 15000205, level: 30 }, { id: 15000257, level: 3 }, { id: 999, level: 1 }] });
    const by = (id: number) => r.shadows.find((s) => s.id === id)!;
    for (const s of LARGE_SHADOW) expect(by(s.id).status).toBe("modelled");
    expect(by(SHADOW.doubleStrafeII).verified).toBe("exact");
    expect(by(SHADOW.wildAwakeningII).verified).toBe("approx");
    expect(by(15000205).status).toBe("in-panel");
    expect(by(15000257).status).toBe("no-pve-damage");
    expect(by(999).status).toBe("unsupported");
  });
  it("Wild Awakening II Lv4 multiplies Falconry by 2.04", () => {
    const base = row(sim(H1), "bird:falconry")!;
    const wa = row(sim({ ...H1, shadow: [{ id: SHADOW.wildAwakeningII, level: 4 }] }), "bird:falconry")!;
    expect(wa.perHit / base.perHit).toBeCloseTo(2.04, 9);
  });
  it("Falconry Mastery II adds trigger rate and (INT+DEX) P.DMG", () => {
    const base = row(sim(H1), "bird:falconry")!;
    const fm = row(sim({ ...H1, shadow: [{ id: SHADOW.falconryMasteryII, level: 5 }] }), "bird:falconry")!;
    expect(fm.hits / base.hits).toBeCloseTo((0.408 + 0.3) / 0.408, 9);
    expect(fm.perHit).toBeGreaterThan(base.perHit);
  });
  it("Ace models: tier mix without the node; shadow 5 × 7.2%; + Time Holder 6 × 7.6%; node ×1.026", () => {
    const base = sim(H1); // no node: 1.20/1.25/1.30 mix, mean 1.2725, Boomerang 3 hits
    const node = [{ id: SHADOW.aceTamer, level: 4 }];
    const ace = sim({ ...H1, shadow: node });
    const th = sim({ ...H1, shadow: node, combat: { ace: "shadow+timeholder" } });
    const mix = sim({ ...H1, shadow: node, combat: { ace: "none" } });
    const wolf = (r: typeof base) => row(r, "wolf")!.perHit;
    expect(wolf(ace) / wolf(base)).toBeCloseTo((1.36 * 1.026) / 1.2725, 9);
    expect(wolf(th) / wolf(base)).toBeCloseTo((1.456 * 1.026) / 1.2725, 9);
    expect(wolf(mix) / wolf(base)).toBeCloseTo(1.026, 9);
    expect(row(base, "bird:boomerang")!.hits).toBe(27); // 9 casts × 3
    expect(row(ace, "bird:boomerang")!.hits).toBe(45); // × 5
    expect(row(th, "bird:boomerang")!.hits).toBe(54); // × 6
  });
  it("Prowling and Nature nodes raise trigger counts", () => {
    const base = sim(H1);
    const r = sim({ ...H1, shadow: [{ id: SHADOW.prowlingWolf, level: 5 }, { id: SHADOW.natureFriendlyI, level: 3 }] });
    expect(row(r, "wolf")!.hits / row(base, "wolf")!.hits).toBeCloseTo(0.0375 / 0.02, 9);
    expect(row(r, "bird:blitz")!.hits / row(base, "bird:blitz")!.hits).toBeCloseTo(36 / 30, 9);
  });
  it("True Sight I extends True Sight to 28.75 s and adds Final P.DMG during it", () => {
    const ts = { ...H1, buffs: [BUFF.trueSight] };
    expect(sim(ts).buffs[0].uptime).toBeCloseTo(40 / 60, 9);
    const tsI = sim({ ...ts, shadow: [{ id: SHADOW.trueSightI, level: 5 }] });
    expect(tsI.buffs[0].uptime).toBeCloseTo(48.75 / 60, 9);
    expect(resolveStats({ ...ts, shadow: [{ id: SHADOW.trueSightI, level: 5 }] }, catalog).panel["Final P.DMG Bonus"]).toBe(114 + 17.5);
    expect(tsI.total).toBeGreaterThan(sim(ts).total);
  });
});

describe("6. buffs on the timeline (approx)", () => {
  it("True Sight is up 0-20 s and 40-60 s only", () => {
    const off = sim(H1);
    const on = sim({ ...H1, buffs: [BUFF.trueSight] });
    const n = (r: SimResult) => row(r, "normal")!;
    // Two thirds of the normals get the True Sight hit, one third do not.
    const tsHit = simulate({ ...H1, buffs: [BUFF.trueSight] }, { targetId: PHREEONI }, { ...opts, seconds: 20 }, catalog);
    expect(n(on).total).toBeGreaterThan(n(off).total);
    expect(n(on).perHit).toBeLessThan(row(tsHit, "normal")!.perHit);
    expect(on.buffs[0].verified).toBe("approx");
  });
  it("Improve Concentration lowers the boss Final P.DMG RED by 50 points", () => {
    const off = row(sim(H1), "normal")!.perHit;
    const on = row(sim({ ...H1, buffs: [BUFF.improveConcentration] }), "normal")!.perHit;
    // Bare: net 1.14 - 3.671 -> 1/(1+2.531) vs 1/(1+2.031)
    expect(on / off).toBeCloseTo(3.531 / 3.031, 3);
    expect(row(sim({ ...H1, buffs: [BUFF.improveConcentration] }, DUMMY), "normal")!.perHit).toBe(row(sim(H1, DUMMY), "normal")!.perHit);
  });
  it("Elemental Arrow Array +20% for 8 s every 20 s (owner, 24 Oct)", () => {
    const r = sim({ ...H1, buffs: [BUFF.elementalArrowArray] });
    expect(r.buffs[0].uptime).toBeCloseTo(24 / 60, 9);
    expect(r.total).toBeGreaterThan(sim(H1).total);
  });
  it("Arrow Array is +0.20 in the additive pool, not a separate x1.20 (L10, 8 Nov)", () => {
    // 1 s fight inside the first Array and True Sight windows; H1 has no Focused marks:
    // pool 1.20 (TS) -> 1.40 (TS + Array) = x7/6; a separate x1.20 would give x1.20.
    const one = (buffs: string[]) =>
      simulate({ ...H1, buffs }, { targetId: "Phreeoni:160" }, { seconds: 1, stacks: "full" }, catalog).sources.find((s) => s.id === "normal")!.perHit;
    expect(one([BUFF.trueSight, BUFF.elementalArrowArray]) / one([BUFF.trueSight])).toBeCloseTo(1.4 / 1.2, 3);
  });
  // 22 Oct tooltips: star 4 PvE +40% for 12 s, star 5 24 s. SP1/SP2 (24 Oct): Elegy has PvE damage.
  it("Spooky Lamp stars: verified +40%, 12 s / 24 s; Elegy zone 6 ticks per cast (approx)", () => {
    expect(spookyStar(4)).toMatchObject({ buffPct: 40, seconds: 12, period: 40, elegyCoef: 20, elegyScale: 2, elegyTicks: 6 });
    // Owner, 22 Oct: cooldown 40 s at star 4 and 5.
    expect(spookyStar(4).verified).toEqual({ buffPct: "exact", seconds: "exact", period: "exact", elegy: "approx" });
    expect(spookyStar(5).verified.period).toBe("exact");
    expect(spookyStar(5, { period: 50 }).verified.period).toBe("approx");
    expect(spookyStar(5)).toMatchObject({ seconds: 24, elegyCoef: 20, elegyTicks: 6 });
    expect(spookyStar(3).verified.seconds).toBe("approx"); // stars 1-3 not seen in game
    expect(() => spookyStar(6)).toThrow();
    const four = sim({ ...H1, buffs: [BUFF.spookyLamp], spirit: { id: "spooky-lamp", stars: 4 } });
    const five = sim({ ...H1, buffs: [BUFF.spookyLamp], spirit: { id: "spooky-lamp", stars: 5 } });
    expect(four.buffs[0].uptime).toBeCloseTo(24 / 60, 9);
    expect(five.buffs[0].uptime).toBeCloseTo(44 / 60, 9); // 0-24 s and 40-60 s
    expect(four.buffs[0].verified).toBe("approx"); // buff confirmed; Elegy damage is calibrated
    // Casts at 0 and 40 s, 6 ticks each, never past 60 s.
    expect(row(four, "spirit:elegy")!.hits).toBe(12);
    expect(row(four, "spirit:elegy")!.verified).toBe("approx");
    expect(row(four, "spirit:elegy")!.label).toContain("ประมาณ");
    expect(five.total).toBeGreaterThan(four.total);
    // Selecting the spirit without the buff adds nothing.
    expect(sim({ ...H1, spirit: { id: "spooky-lamp", stars: 5 } }).total).toBe(sim(H1).total);
  });
  it("Spooky options: cooldown override moves the Elegy casts too", () => {
    const fifty = sim({ ...H1, buffs: [BUFF.spookyLamp], spirit: { id: "spooky-lamp", stars: 4, period: 50 } });
    expect(fifty.buffs[0].uptime).toBeCloseTo(22 / 60, 9); // 0-12 s and 50-60 s
    expect(row(fifty, "spirit:elegy")!.hits).toBe(12); // 0-5 s and 50-55 s
    const five50 = sim({ ...H1, buffs: [BUFF.spookyLamp], spirit: { id: "spooky-lamp", stars: 5, period: 50 } });
    expect(five50.buffs[0].uptime).toBeCloseTo(34 / 60, 9); // 0-24 s and 50-60 s
    const short = simulate({ ...H1, buffs: [BUFF.spookyLamp], spirit: { id: "spooky-lamp", stars: 4 } }, { targetId: PHREEONI }, { seconds: 42, stacks: "timeline" }, catalog);
    expect(row(short, "spirit:elegy")!.hits).toBe(8); // 6 + ticks at 40 and 41 s
  });
  it("True Sight P.ATK part is exact (panel 16768); its other parts stay approx", () => {
    const r = sim({ ...H1, buffs: [BUFF.trueSight] });
    const parts = r.buffs[0].parts;
    expect(parts.find((x) => x.effect.startsWith("P.ATK"))!.verified).toBe("exact");
    expect(parts.find((x) => x.effect.startsWith("Crit"))!.verified).toBe("approx");
    expect(r.buffs[0].verified).toBe("approx");
  });
});
