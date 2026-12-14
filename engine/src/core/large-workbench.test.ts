import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CharacterReview } from "./character-profile";
import type { DivinityCatalog } from "./divinity-comparison";
import type { Catalog, Target } from "./types";
import {
  referenceBirdRaw,
  referenceAceProfile,
  referencePacketHit,
  referenceShadowAttack,
} from "./workbench-reference";
import {
  applyWorkbenchBuffs,
  emptyTrialChanges,
  expectedNatureCounts,
  expectedWorkbenchDamage,
  projectWorkbenchRunes,
  runeTraits,
  workbenchAnchor,
  type WorkbenchSettings,
} from "./large-workbench";
const data = (name: string) =>
  JSON.parse(readFileSync(name === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${name}.json`, "utf8"));
function fixture() {
  const profile = data("local-character") as CharacterReview,
    preset = profile.presets.find((p) => p.size === "Large")!;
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
  const divinity = data("divinity-catalog") as DivinityCatalog;
  const settings: WorkbenchSettings = {
    targetId: "Phreeoni:160",
    element: "Neutral",
    attackRate: 5,
    falconChance: 30,
    natureChance: 36,
    wolfChance: 20.75,
    natureEnabled: true,
    wolfEnabled: true,
    shadowEnabled: true,
    natureCooldown: 2.7,
    natureWeights: [1, 1, 1],
    aceStacks: 3,
    trueSight: false,
    array: false,
    buffsBoth: false,
  };
  const anchor = workbenchAnchor(profile, preset, catalog, settings);
  const original = [...preset.runes].sort((a, b) => a.slot! - b.slot!);
  return { profile, preset, catalog, divinity, settings, anchor, original };
}
describe("Large deterministic build workbench", () => {
  it("uses MAX Steel Crow and preserves the source DEX>INT/DEX<=INT branches", () => {
    const f = fixture(),
      b = structuredClone(f.anchor.build);
    b.stats.dex = 8;
    b.stats.int = 1;
    // Source U15 and U8/U9/U10/U14: B=96+1+2=99, no obsolete flats in the DEX branch.
    expect(
      [1510122, 1510123, 1511121, 1513001].map((id) =>
        referenceBirdRaw(b, f.catalog, id),
      ),
    ).toEqual([198, 1188, 2376, 792]);
    b.stats.int = 2;
    expect(referenceBirdRaw(b, f.catalog, 1510122)).toBe(202);
    b.stats.dex = 1;
    b.stats.int = 8;
    expect(
      [1510122, 1510123, 1511121, 1513001].map((id) =>
        referenceBirdRaw(b, f.catalog, id),
      ),
    ).toEqual([998, 3588, 9576, 792]);
  });
  it("reproduces all four saved workbook raw bird values with the workbook inputs", () => {
    const evidence = JSON.parse(
      readFileSync("research/arang-raw-20261017/cells.json", "utf8"),
    );
    const output = evidence.sheets.find(
      (s: { name: string }) => s.name === "Output",
    ).cells;
    const f = fixture(),
      b = structuredClone(f.anchor.build);
    b.stats.dex = output.C5.cached;
    b.stats.int = output.F4.cached;
    for (const [id, cell] of [
      [1510122, "U8"],
      [1510123, "U9"],
      [1511121, "U10"],
      [1513001, "U14"],
    ] as const)
      expect(referenceBirdRaw(b, f.catalog, id)).toBe(output[cell].cached);
  });
  it("uses sheet Ace coefficients/cap and applies Wild Awakening II to Falconry only", () => {
    const f = fixture(),
      b = structuredClone(f.anchor.build);
    expect(referenceAceProfile(b).cap).toBe(6);
    expect(referenceAceProfile(b).perStack).toBeCloseTo(0.076, 12);
    b.mechanics.shadowNodeLevels["15000230"] = 3;
    expect(referenceAceProfile(b).cap).toBe(5);
    expect(referenceAceProfile(b).perStack).toBeCloseTo(0.072, 12);
    b.mechanics.shadowNodeLevels["15000230"] = 0;
    expect(referenceAceProfile(b)).toEqual({ cap: 4, perStack: 0.05 });
    const before = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    const withoutWild = structuredClone(f.anchor.build);
    withoutWild.mechanics.shadowNodeLevels["15000228"] = 0;
    const after = expectedWorkbenchDamage(
      withoutWild,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    // In-game tooltip: Wild Awakening II Lv4 = Falconry Mastery damage +104%.
    const row = (r: typeof before, id: string) =>
      r.rows.find((x) => x.id === id)!;
    expect(row(before, "bird").hit / row(after, "bird").hit).toBeCloseTo(2.04, 2);
    for (const r of before.rows)
      if (r.id !== "bird") expect(r.damage).toBe(row(after, r.id).damage);
  });
  it("matches inner/outer floors and additive source groups on a hand-calculated packet", () => {
    const f = fixture(),
      b = structuredClone(f.anchor.build);
    const catalog = {
      ...f.catalog,
      targets: f.catalog.targets.map((t) =>
        t.id === b.targetId ? { ...t, element: "Neutral" } : t,
      ),
    };
    Object.assign(b.stats, {
      critDamage: 250,
      critReduction: 0,
      physicalBonus: 7,
      physicalBonusPercent: 0,
      physicalReduction: 0,
      finalPhysicalBonus: 50,
      elementEnhance: 0,
      neutralEnhance: 0,
      bonusElement: 0,
      bonusRace: 0,
      finalDamageBonus: 0,
      finalDamageReduction: 0,
      sizeEnhance: 0,
    });
    b.attackElement = "Neutral";
    b.targetReductionOverride = 0.3;
    const packet = {
      raw: 100,
      beast: false,
      critical: true,
      damageIncrease: 0.2,
      focused: 0.4,
      array: 0.07,
    };
    // floor(257 * 1.2 * .75 * 1.6 * 1.07), NOT 1.2*1.4 for the same Damage Increase bucket.
    expect(referencePacketHit(b, catalog, packet)).toBe(395);
    // Beasts use size base1 and no Focused/Array; Ace .5 belongs to BeastDMG.
    expect(
      referencePacketHit(b, catalog, {
        ...packet,
        beast: true,
        beastBonus: 0.5,
      }),
    ).toBe(555);
    // Q103 floors flat P.DMG before AL4's inner floor: floor(250.2+7), not floor(250.2+7.9).
    b.stats.critDamage = 250.2;
    b.stats.physicalBonus = 7.9;
    expect(referencePacketHit(b, catalog, packet)).toBe(395);
    expect(
      referencePacketHit(b, catalog, {
        ...packet,
        beast: true,
        beastBonus: 0.5,
        focused: 0,
        array: 0,
      }),
    ).toBe(555);
  });
  it("includes first-shot Owl, failed-Prowling Bite and selected Shadow skill levels", () => {
    const f = fixture(),
      out = expectedWorkbenchDamage(
        f.anchor.build,
        f.catalog,
        f.settings,
        f.anchor.scenario,
      );
    expect(out.rows.find((r) => r.id === "owl")!.count).toBe(8);
    expect(out.rows.find((r) => r.id === "wolf")!.count).toBeCloseTo(62.25, 8);
    expect(out.rows.find((r) => r.id === "wolf:bite")!.count).toBeCloseTo(
      28.53,
      8,
    );
    // Both use P.ATK*750% at Lv10 (U11/U13). Prowling order2 is the execute bonus, not its raw coefficient.
    expect(
      out.rows.find((r) => r.id === "wolf")!.hit /
        out.rows.find((r) => r.id === "wolf:bite")!.hit,
    ).toBeCloseTo(1, 12);
    expect(
      out.rows.find((r) => r.id === "shadow:double-strafe")!.count,
    ).toBeCloseTo(114, 8);
    expect(
      out.rows.find((r) => r.id === "shadow:focused-shot")!.count,
    ).toBeCloseTo(90, 8);
    const ds = referenceShadowAttack(
      f.anchor.build,
      f.catalog,
      [15000217, 15000219],
      1500121,
    )!;
    expect(ds.level).toBe(7);
    expect(ds.chance).toBe(0.38);
    expect(f.anchor.build.mechanics.finalPhysicalPenetration).toBeCloseTo(
      26.235002279281616,
      8,
    );
  });
  it("calculates Ace accumulation and refresh at cap instead of reading the legacy average input", () => {
    const f = fixture(),
      s = {
        ...f.settings,
        falconChance: 100,
        natureEnabled: false,
        wolfEnabled: false,
        shadowEnabled: false,
      };
    const a = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      s,
      f.anchor.scenario,
    );
    expect(a.reference!.aceCap).toBe(6);
    expect(a.reference!.meanAceStacks).toBeCloseTo(5.93, 8);
    expect(a.reference!.meanFocusedStacks).toBe(0);
    expect(a.reference!.boomerangCasts).toBe(0);
    expect(a).toEqual(
      expectedWorkbenchDamage(
        f.anchor.build,
        f.catalog,
        { ...s, aceStacks: 6 },
        f.anchor.scenario,
      ),
    );
    const p = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      { ...s, precision: true },
      f.anchor.scenario,
      1,
      true,
    );
    // The first Precision window precedes accumulation; the second outlasts the seven-second expiry.
    expect(p.reference!.meanAceStacks).toBeCloseTo(5.79, 8);
  });
  it("Boomerang consumes positive Ace into hit counts and includes the source BeastDMG Ace bonus", () => {
    const f = fixture(),
      a = expectedWorkbenchDamage(
        f.anchor.build,
        f.catalog,
        f.settings,
        f.anchor.scenario,
      );
    const row = a.rows.find((r) => r.id === "nature:boomerang")!;
    expect(a.reference!.boomerangCasts).toBeGreaterThan(0);
    expect(row.count).toBeGreaterThanOrEqual(a.reference!.boomerangCasts);
    expect(row.count).toBeLessThanOrEqual(
      a.reference!.aceCap * a.reference!.boomerangCasts,
    );
    // Disable Shadow DS to isolate per-hit Ace behavior from its timed target debuff.
    const s = { ...f.settings, shadowEnabled: false };
    const before = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      s,
      f.anchor.scenario,
    );
    const withoutAce = referencePacketHit(f.anchor.build, f.catalog, {
      raw: referenceBirdRaw(f.anchor.build, f.catalog, 1513001),
      beast: true,
      critical: true,
      damageIncrease: 0,
      focused: 0,
      array: 0,
      beastBonus: 0,
    });
    const boom = before.rows.find((r) => r.id === "nature:boomerang")!;
    expect(boom.hit).toBeGreaterThan(withoutAce);
    expect(boom.hit).toBeLessThanOrEqual(
      referencePacketHit(f.anchor.build, f.catalog, {
        raw: referenceBirdRaw(f.anchor.build, f.catalog, 1513001),
        beast: true,
        critical: true,
        damageIncrease: 0,
        focused: 0,
        array: 0,
        beastBonus: 6 * 0.076,
      }),
    );
    expect(a).toEqual(
      expectedWorkbenchDamage(
        f.anchor.build,
        f.catalog,
        f.settings,
        f.anchor.scenario,
      ),
    );
  });
  it("keeps Owl and beasts Neutral when the weapon arrow element changes", () => {
    const f = fixture(),
      neutral = expectedWorkbenchDamage(
        f.anchor.build,
        f.catalog,
        f.settings,
        f.anchor.scenario,
      );
    const b = structuredClone(f.anchor.build);
    b.attackElement = "Holy";
    b.stats.elementEnhance = 0;
    const holy = expectedWorkbenchDamage(
      b,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    for (const id of ["owl", "bird", "wolf", "wolf:bite"])
      expect(holy.rows.find((r) => r.id === id)!.hit).toBe(
        neutral.rows.find((r) => r.id === id)!.hit,
      );
    expect(holy.rows.find((r) => r.id === "normal")!.hit).not.toBe(
      neutral.rows.find((r) => r.id === "normal")!.hit,
    );
  });
  it("separates sheet-average and active buffs without applying True Sight uptime twice", () => {
    const f = fixture(),
      settings = { ...f.settings, trueSight: true, spooky: true };
    const average = applyWorkbenchBuffs(
      f.anchor.build,
      f.preset,
      f.catalog,
      settings,
      true,
    );
    const active = applyWorkbenchBuffs(
      f.anchor.build,
      f.preset,
      f.catalog,
      { ...settings, buffMode: "active" },
      true,
    );
    expect(
      average.build.stats.critDamage - f.anchor.build.stats.critDamage,
    ).toBe(50);
    expect(
      active.build.stats.critDamage - f.anchor.build.stats.critDamage,
    ).toBe(100);
    expect(
      average.build.stats.atkMultiplier - f.anchor.build.stats.atkMultiplier,
    ).toBeCloseTo(0.25, 12);
    expect(
      active.build.stats.atkMultiplier - f.anchor.build.stats.atkMultiplier,
    ).toBeCloseTo(0.5, 12);
    expect(average.pveMultiplier).toBeCloseTo(1.34, 12);
    expect(active.pveMultiplier).toBeCloseTo(1.6, 12);
    const base = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      { ...f.settings, array: true },
      f.anchor.scenario,
    );
    const arrayAverage = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      { ...f.settings, array: true },
      f.anchor.scenario,
      1,
      true,
    );
    const arrayActive = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      { ...f.settings, array: true, buffMode: "active" },
      f.anchor.scenario,
      1,
      true,
    );
    expect(
      arrayAverage.rows.find((r) => r.id === "normal")!.hit /
        base.rows.find((r) => r.id === "normal")!.hit,
    ).toBeCloseTo(1.07, 8);
    expect(
      arrayActive.rows.find((r) => r.id === "normal")!.hit /
        base.rows.find((r) => r.id === "normal")!.hit,
    ).toBeCloseTo(1.2, 8);
    expect(arrayAverage.rows.find((r) => r.id === "bird")!.hit).toBe(
      base.rows.find((r) => r.id === "bird")!.hit,
    );
  });
  it("follows sheet Nature INT-above3000 P.ATK without the previous client-only Steel Crow fallback", () => {
    const f = fixture();
    const out = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      { ...emptyTrialChanges(), finalInt: 100 },
    );
    expect(out.build.stats.int).toBe(711);
    expect(out.build.stats.patk).toBe(f.anchor.build.stats.patk);
    const excess = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      { ...emptyTrialChanges(), finalInt: 2500 },
    );
    expect(excess.build.stats.int).toBe(3111);
    expect(excess.build.stats.patk - f.anchor.build.stats.patk).toBeCloseTo(
      444 * f.anchor.build.stats.atkMultiplier,
      6,
    );
    expect(f.anchor.build.stats.int).toBe(611);
  });
  it("converts item INT4 and Increase INT308 without confusing Luck6", () => {
    const f = fixture();
    const next = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      { ...emptyTrialChanges(), finalInt: 100 },
      { 4: 100, 308: 0.08 },
      { intIncreasePercent: 16 },
    );
    // Conditional inverse611/1.16; floor((that+100)*1.24)+100=877.
    expect(next.build.stats.int).toBe(877);
    expect(next.build.stats.patk).toBe(f.anchor.build.stats.patk);
    expect(next.notes.some((n) => n.startsWith("INT จากของ:"))).toBe(true);
    expect(
      next.notes.some((n) => n.includes("ยังไม่แปลง") && /INT/.test(n)),
    ).toBe(false);
    expect(() =>
      projectWorkbenchRunes(
        f.profile,
        f.preset,
        f.anchor.build,
        f.original,
        f.divinity,
        emptyTrialChanges(),
        { 4: 100 },
      ),
    ).toThrow("ต้องระบุ Increase INT");
    const luck = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      emptyTrialChanges(),
      { 6: 100 },
    );
    expect(luck.build.stats.int).toBe(611);
    expect(luck.notes.some((n) => n.includes("ยังไม่แปลง"))).toBe(true);
  });
  it("feeds item INT into birds and Nature's excess-INT P.ATK term", () => {
    const f = fixture();
    const next = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      emptyTrialChanges(),
      { 4: 2200 },
      { intIncreasePercent: 16 },
    );
    expect(next.build.stats.int).toBe(3163);
    expect(next.build.stats.patk - f.anchor.build.stats.patk).toBeCloseTo(
      652 * f.anchor.build.stats.atkMultiplier,
      6,
    );
    for (const id of [1510122, 1510123, 1511121, 1513001])
      expect(referenceBirdRaw(next.build, f.catalog, id)).toBeGreaterThan(
        referenceBirdRaw(f.anchor.build, f.catalog, id),
      );
  });
  it("includes the source Spooky zone packet and rank-dependent averaged buff without extra proc rolls", () => {
    const f = fixture(),
      settings = { ...f.settings, spooky: true, shadowEnabled: false };
    for (const level of [0, 1, 4, 5]) {
      const s = { ...settings, spookyLevel: level };
      const buff = applyWorkbenchBuffs(
        f.anchor.build,
        f.preset,
        f.catalog,
        s,
        true,
      );
      expect(buff.pveMultiplier).toBeCloseTo(level === 5 ? 1.24 : 1.12, 12);
      const out = expectedWorkbenchDamage(
        buff.build,
        f.catalog,
        s,
        f.anchor.scenario,
        buff.pveMultiplier,
        true,
      );
      const row = out.rows.find((r) => r.id === "spooky")!;
      expect(row.count).toBeCloseTo(1.5, 12);
      // Source U16 is a six-tick aggregated raw packet; AL16 adds flat once.
      const golden = referencePacketHit(buff.build, f.catalog, {
        raw: Math.floor(buff.build.stats.patk * (level === 0 ? 20 : 40)) * 6,
        beast: false,
        critical: true,
        damageIncrease: level === 5 ? 0.24 : 0.12,
        focused: 0,
        array: 0,
      });
      expect(row.hit / golden).toBeCloseTo(1, 12);
      expect(out.rows.find((r) => r.id === "normal")!.count).toBe(300);
      expect(out.rows.find((r) => r.id === "bird")!.count).toBeCloseTo(90, 10);
    }
  });
  it("keeps the sheet True Sight P.ATK/Crit branch instead of inventing a PEN-based formula", () => {
    const f = fixture(),
      projected = projectWorkbenchRunes(
        f.profile,
        f.preset,
        f.anchor.build,
        f.original,
        f.divinity,
        emptyTrialChanges(),
        { 314: 10 },
      );
    const out = applyWorkbenchBuffs(
      projected.build,
      f.preset,
      f.catalog,
      { ...f.settings, trueSight: true },
      true,
    );
    expect(out.build.stats.critDamage).toBe(
      projected.build.stats.critDamage + 50,
    );
    expect(out.build.mechanics.finalPhysicalPenetration).toBe(
      projected.build.mechanics.finalPhysicalPenetration,
    );
    expect(out.build.stats.patk).toBe(
      Math.floor(
        (projected.build.stats.patk *
          (projected.build.stats.atkMultiplier + 0.25)) /
          projected.build.stats.atkMultiplier,
      ),
    );
  });
  it("Precision replaces normal windows without any additional bird/proc rolls", () => {
    const f = fixture();
    const base = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    const settings = {
      ...f.settings,
      precision: true,
      precisionAttackRate: 1,
      precisionCooldown: 40,
    };
    const trial = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      settings,
      f.anchor.scenario,
      1,
      true,
    );
    expect(trial.precisionSeconds).toBe(20);
    expect(trial.rows.find((r) => r.id === "normal")!.count).toBe(200);
    expect(trial.rows.find((r) => r.id === "precision")!.count).toBe(60);
    expect(trial.rows.find((r) => r.id === "bird")!.count).toBeCloseTo(
      (base.rows.find((r) => r.id === "bird")!.count * 2) / 3,
      10,
    );
    expect(trial.natureAttempts).toBeCloseTo((base.natureAttempts * 2) / 3, 10);
    const crit = structuredClone(f.anchor.build);
    crit.stats.critDamage += 42;
    const changed = expectedWorkbenchDamage(
      crit,
      f.catalog,
      settings,
      f.anchor.scenario,
      1,
      true,
    );
    expect(changed.rows.find((r) => r.id === "precision")!.hit).toBeGreaterThan(
      trial.rows.find((r) => r.id === "precision")!.hit,
    );
    expect(changed.rows.find((r) => r.id === "bird")!.hit).toBeGreaterThan(
      trial.rows.find((r) => r.id === "bird")!.hit,
    );
  });
  it("Improve subtracts fifty percentage points once; averaged Spooky and True Sight add in one group", () => {
    const f = fixture(),
      settings = {
        ...f.settings,
        improve: true,
        spooky: true,
        trueSight: true,
      };
    const b = structuredClone(f.anchor.build);
    b.targetReductionOverride = 0.5;
    const out = applyWorkbenchBuffs(b, f.preset, f.catalog, settings, true);
    expect(out.build.targetReductionOverride).toBe(0);
    const ts = applyWorkbenchBuffs(
      b,
      f.preset,
      f.catalog,
      { ...settings, spooky: false },
      true,
    );
    expect(out.pveMultiplier - ts.pveMultiplier).toBeCloseTo(0.24, 10);
    const low = applyWorkbenchBuffs(
      { ...b, targetReductionOverride: 0.2 },
      f.preset,
      f.catalog,
      settings,
      true,
    );
    expect(low.build.targetReductionOverride).toBeCloseTo(-0.3, 10);
    expect(b.targetReductionOverride).toBe(0.5);
    expect(
      applyWorkbenchBuffs(b, f.preset, f.catalog, settings, false).build,
    ).toEqual(b);
  });
  it("has the exact no-cooldown expected count and failed-Falcon gate", () => {
    const n = expectedNatureCounts(5, 30, 30, 60, [0, 0, 0], [1, 1, 1]);
    expect(n.attempts).toBeCloseTo(63, 10);
    n.counts.forEach((c) => expect(c).toBeCloseTo(21, 8));
    expect(
      expectedNatureCounts(5, 100, 100, 60, [0, 0, 0], [1, 1, 1]).counts,
    ).toEqual([0, 0, 0]);
  });
  it("separate cooldowns constrain each child, retaining ready-child alternatives", () => {
    const n = expectedNatureCounts(5, 0, 100, 60, [0, 3, 60], [1, 1, 1]);
    expect(n.counts[0]).toBeGreaterThan(n.counts[1]);
    expect(n.counts[1]).toBeLessThanOrEqual(21);
    expect(n.counts[2]).toBeLessThanOrEqual(1.001);
    expect(n.counts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(
      n.attempts + 1e-7,
    );
    expect(n.counts).toEqual(
      expectedNatureCounts(5, 0, 100, 60, [0, 3, 60], [1, 1, 1]).counts,
    );
  });
  it("preserves the actual profile and returns an exact zero-delta control", () => {
    const f = fixture(),
      before = JSON.stringify(f.profile);
    const next = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      emptyTrialChanges(),
    );
    expect(next.build.stats).toEqual(f.anchor.build.stats);
    expect(next.rawDelta).toEqual({});
    expect(next.notes).toEqual([]);
    const a = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    const b = expectedWorkbenchDamage(
      next.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    expect(a).toEqual(b);
    expect(a.total).toBeGreaterThan(0);
    expect(a.rows.find((r) => r.id === "normal")!.count).toBe(300);
    expect(a.rows.find((r) => r.id === "bird")!.count).toBeCloseTo(90, 8);
    expect(JSON.stringify(f.profile)).toBe(before);
  });
  it("subtracts Scythe permanent all-race5 points when replacing the actual unlocked piece", () => {
    const f = fixture();
    const replacement = f.profile.ownedRunes.find(
      (r) => r.uid === "270" && r.part === 8 && !r.light,
    )!;
    const selected = [...f.original.slice(0, 7), replacement];
    const next = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      selected,
      f.divinity,
      emptyTrialChanges(),
    );
    // Phreeoni is Brute (property109). Item main/deputy deltas are separate
    // from light21077's permanent5 points; the active toggle is irrelevant.
    expect(f.anchor.build.bonusRaceTarget).toBe("Brute");
    expect(
      next.build.stats.bonusRace - f.anchor.build.stats.bonusRace,
    ).toBeCloseTo((next.rawDelta[109] ?? 0) * 100 - 5, 10);
    expect(
      next.notes.some((n) => n.startsWith("Reaper ถาวร:") && n.includes("-5")),
    ).toBe(true);
    expect(f.original[7].light).toBe(true);
  });
  it("adds Scythe permanent5 only for a newly selected unlocked piece, independent of its active toggle", () => {
    const f = fixture();
    // Synthetic baseline without this light; owned item metadata stays intact.
    f.preset.runes = f.preset.runes.map((r) => ({ ...r, light: false }));
    const next = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      emptyTrialChanges(),
    );
    expect(next.build.stats.bonusRace - f.anchor.build.stats.bonusRace).toBe(5);
    expect(next.rawDelta).toEqual({});
  });
  it("retains non-arrow element deltas from Divinity/Enchant for highest-element effects", () => {
    const f = fixture();
    const next = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      { ...emptyTrialChanges(), neutral: 10 },
      { 152: 2, 153: -0.1 },
    );
    const stat = (id: number) => f.preset.stats.find((s) => s.id === id)!.value;
    expect(next.elementEnhancements).toHaveLength(10);
    expect(next.elementEnhancements[0]).toBe(next.build.stats.neutralEnhance);
    expect(next.elementEnhancements[6]).toBeCloseTo(stat(152) + 200, 8);
    expect(next.elementEnhancements[7]).toBeCloseTo(stat(153) - 10, 8);
    expect(next.build.attackElement).toBe("Neutral");
  });
  it("counts both gold labels and lists met thresholds without applying speculative suit multipliers", () => {
    const f = fixture();
    const traits = runeTraits(f.original, f.divinity);
    expect(Object.values(traits.groups).reduce((a, b) => a + b, 0)).toBe(
      f.original.reduce((n, r) => n + r.labels.length, 0),
    );
    // Actual IDs101/102/104/106, not five pieces. Check against the captured
    // label IDs rather than a previous narrative count.
    expect(traits.groups[1]).toBe(4);
    expect(traits.suits.map((s) => s.id)).toEqual([1, 5, 11]);
    expect(traits.suits[0].groupName?.en).toBe("Prophet");
    expect(traits.suits[0].name.en).toBe("Ark");
  });
  it("DEX and Crit affect birds; both eligible Warg branches also respond to Crit", () => {
    const f = fixture(),
      changes = emptyTrialChanges();
    const base = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    changes.finalDex = 100;
    const d = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      changes,
    );
    const dex = expectedWorkbenchDamage(
      d.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    for (const row of dex.rows.filter(
      (r) => r.id === "bird" || r.id.startsWith("nature:"),
    ))
      expect(row.hit).toBeGreaterThan(
        base.rows.find((r) => r.id === row.id)!.hit,
      );
    const c = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      f.original,
      f.divinity,
      { ...emptyTrialChanges(), crit: 42 },
    );
    const crit = expectedWorkbenchDamage(
      c.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    expect(crit.rows.find((r) => r.id === "normal")!.hit).toBeGreaterThan(
      base.rows.find((r) => r.id === "normal")!.hit,
    );
    for (const row of crit.rows.filter(
      (r) =>
        r.id === "bird" ||
        r.id.startsWith("nature:") ||
        r.id.startsWith("wolf"),
    )) {
      expect(row.hit).toBeGreaterThan(
        base.rows.find((r) => r.id === row.id)!.hit,
      );
      expect(row.count).toBe(base.rows.find((r) => r.id === row.id)!.count);
    }
  });
  it("uses exactly one critical multiplier for Falconry and every Nature hit without changing proc counts", () => {
    const f = fixture();
    expect(f.anchor.scenario.effectiveCritChance).toBe(100);
    expect(f.anchor.build.combat.birdCrit).toBe(true);
    const noncritical = structuredClone(f.anchor.build);
    noncritical.combat.birdCrit = false;
    const a = expectedWorkbenchDamage(
      noncritical,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    const b = expectedWorkbenchDamage(
      f.anchor.build,
      f.catalog,
      f.settings,
      f.anchor.scenario,
    );
    for (const row of b.rows) {
      const old = a.rows.find((r) => r.id === row.id)!;
      expect(row.count).toBe(old.count);
      if (row.id === "bird" || row.id.startsWith("nature:"))
        // The flat P.DMG term is added after Crit. It is not multiplied by Crit.
        expect(row.hit).toBeGreaterThan(old.hit);
      else expect(row.hit).toBe(old.hit);
    }
    expect(b.natureAttempts).toBe(a.natureAttempts);
    expect(b.natureCasts).toBe(a.natureCasts);
  });
  it("distinguishes final P.ATK percentage from Increase P.ATK points", () => {
    const f = fixture();
    const project = (c: Partial<ReturnType<typeof emptyTrialChanges>>) =>
      projectWorkbenchRunes(
        f.profile,
        f.preset,
        f.anchor.build,
        f.original,
        f.divinity,
        { ...emptyTrialChanges(), ...c },
      ).build;
    expect(
      project({ finalAtkPercent: 10 }).stats.patk / f.anchor.build.stats.patk,
    ).toBeCloseTo(1.1, 10);
    expect(
      project({ increaseAtkPoints: 10 }).stats.patk / f.anchor.build.stats.patk,
    ).toBeCloseTo(1 + 0.1 / f.anchor.build.stats.atkMultiplier, 10);
  });
  it("subtracts old item stats and reports changed tags/light/unknown conversions", () => {
    const f = fixture();
    const piece = f.profile.ownedRunes.find(
      (r) =>
        r.part === 1 &&
        r.uid !== f.original[0].uid &&
        r.labels.join() !== f.original[0].labels.join(),
    )!;
    expect(piece).toBeDefined();
    const next = projectWorkbenchRunes(
      f.profile,
      f.preset,
      f.anchor.build,
      [piece, ...f.original.slice(1)],
      f.divinity,
      emptyTrialChanges(),
    );
    expect(next.notes.some((n) => n.includes("แท็กเปลี่ยน"))).toBe(true);
    const bad = [...f.original];
    bad[0] = f.original[1];
    expect(() =>
      projectWorkbenchRunes(
        f.profile,
        f.preset,
        f.anchor.build,
        bad,
        f.divinity,
        emptyTrialChanges(),
      ),
    ).toThrow();
    expect(() =>
      projectWorkbenchRunes(
        f.profile,
        f.preset,
        f.anchor.build,
        [{ ...piece, light: !piece.light }, ...f.original.slice(1)],
        f.divinity,
        emptyTrialChanges(),
      ),
    ).toThrow("คลัง");
  });
  it("Elemental Array affects arrow-family rows but preserves Neutral beast hits", () => {
    const f = fixture();
    f.settings.element = "Holy";
    f.settings.array = true;
    const anchor = workbenchAnchor(f.profile, f.preset, f.catalog, f.settings);
    const a = expectedWorkbenchDamage(
      anchor.build,
      f.catalog,
      f.settings,
      anchor.scenario,
      1,
      false,
    );
    const b = expectedWorkbenchDamage(
      anchor.build,
      f.catalog,
      f.settings,
      anchor.scenario,
      1,
      true,
    );
    expect(b.rows.find((r) => r.id === "normal")!.hit).toBeGreaterThan(
      a.rows.find((r) => r.id === "normal")!.hit,
    );
    expect(b.rows.find((r) => r.id === "bird")!.hit).toBe(
      a.rows.find((r) => r.id === "bird")!.hit,
    );
  });
  it("True Sight uses final P.PEN and crit branch and never mutates the panel", () => {
    const f = fixture();
    f.settings.trueSight = true;
    const out = applyWorkbenchBuffs(
      f.anchor.build,
      f.preset,
      f.catalog,
      f.settings,
      true,
    );
    expect(out.build.stats.patk).toBeGreaterThan(f.anchor.build.stats.patk);
    expect(out.build.stats.critDamage).toBeGreaterThan(
      f.anchor.build.stats.critDamage,
    );
    expect(out.pveMultiplier).toBeGreaterThan(1);
    expect(
      applyWorkbenchBuffs(
        f.anchor.build,
        f.preset,
        f.catalog,
        f.settings,
        false,
      ).build,
    ).toEqual(f.anchor.build);
  });
});
