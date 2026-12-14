import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { calculate, critDamage, elementCounter } from "./damage";
import { defaultBuild, emptyDelta } from "./model";
import { parseBuild, validateCatalog } from "./storage";
import type { Catalog, Target } from "./types";
import { FLASH, flashModel } from "./divinity";
import { calibrateBaseAttack } from "./base-attack";
const data = (n: string) =>
  JSON.parse(readFileSync(n === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${n}.json`, "utf8"));
const c: Catalog = {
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
};
const b = () => defaultBuild();
describe("Base ATK measurement and damage model", () => {
  it("recovers the attack multiplier from a DEX reduction in the existing model", () => {
    const s = b();
    const t = c.targets.find((target) => target.id === s.targetId)!;
    const delta = { ...emptyDelta(), dex: -200 };
    const before = critDamage(s, c, t);
    const after = critDamage(s, c, t, delta);
    const measured = calibrateBaseAttack({
      patk: before.patk,
      patkLoss: before.patk - after.patk,
      dexLoss: before.dex - after.dex,
      increaseDex: s.stats.increaseDex,
      dexMeasurement: "total",
    });
    expect(measured.multiplier).toBeCloseTo(s.stats.atkMultiplier, 10);
    const recovered = {
      ...s,
      stats: { ...s.stats, atkMultiplier: measured.multiplier },
    };
    expect(calculate(recovered, c).criticalHit).toBeCloseTo(
      calculate(s, c).criticalHit,
      3,
    );
  });
});
describe("target size selection", () => {
  it("keeps old builds on the database size without changing their stats", () => {
    const old = JSON.parse(JSON.stringify(b()));
    delete old.targetSizeOverride;
    const migrated = parseBuild(old);
    expect(migrated.targetSizeOverride).toBeNull();
    expect(migrated.stats).toEqual(old.stats);
    expect(calculate(migrated, c).dps).toBe(calculate(b(), c).dps);
    expect(() => parseBuild({ ...old, targetSizeOverride: "Boss" })).toThrow();
  });
  it.each([
    ["Small", 1],
    ["Medium", 1],
    ["Large", 0.75],
  ] as const)(
    "uses %s for bow damage and build comparison",
    (size, multiplier) => {
      const s = b();
      const originalTarget = structuredClone(
        c.targets.find((t) => t.id === s.targetId),
      );
      s.stats.sizeEnhance = 0;
      s.stats.attackRate = 2;
      const original = calculate(s, c);
      s.targetSizeOverride = size;
      const r = calculate(s, c);
      expect(r.factors.find((f) => f.name === "Size")?.value).toBe(multiplier);
      expect(r.criticalHit / original.criticalHit).toBeCloseTo(
        multiplier / 0.75,
        10,
      );
      expect(r.dps).toBeCloseTo(r.criticalHit * 2, 5);
      expect(r.gain).toBe(0);
      expect(
        validateCatalog(parseBuild(JSON.parse(JSON.stringify(s))), c)
          .targetSizeOverride,
      ).toBe(size);
      expect(c.targets.find((t) => t.id === s.targetId)).toEqual(
        originalTarget,
      );
    },
  );
  it("uses the actual database size again when the override is removed", () => {
    const s = b();
    s.targetId = "Mistress:160";
    s.stats.sizeEnhance = 0;
    const automatic = calculate(s, c);
    expect(automatic.factors.find((f) => f.name === "Size")?.value).toBe(1);
    s.targetSizeOverride = "Large";
    expect(calculate(s, c).criticalHit / automatic.criticalHit).toBeCloseTo(
      0.75,
      10,
    );
    s.targetSizeOverride = null;
    expect(calculate(s, c).dps).toBe(automatic.dps);
  });
  it("matches Skeleton Card and size enchants to the selected size", () => {
    const s = b();
    s.cards = [{ id: 10101029, slot: "weapon" }];
    s.enchants = ["Large", "Medium"].map((target) => ({
      index: c.enchants.findIndex(
        (e) => e.type === "bonusSize" && e.target === target,
      ),
      level: 10,
      awakening: 0,
      enabled: true,
    }));
    s.targetSizeOverride = "Large";
    expect(calculate(s, c).delta.sizeEnhance).toBe(20);
    s.targetSizeOverride = "Medium";
    expect(calculate(s, c).delta.sizeEnhance).toBe(10);
    s.targetSizeOverride = "Small";
    expect(calculate(s, c).delta.sizeEnhance).toBe(0);
  });
  it("keeps Ignore Size independent of the selected size", () => {
    const s = b();
    const card = c.cards.find((x) => x.effects.some((e) => e.typeId === 3))!;
    s.cards = [{ id: card.id, slot: "weapon" }];
    const automatic = calculate(s, c);
    for (const size of ["Small", "Medium", "Large"] as const) {
      s.targetSizeOverride = size;
      const r = calculate(s, c);
      expect(r.factors.find((f) => f.name === "Size")?.value).toBe(1);
      expect(r.criticalHit).toBe(automatic.criticalHit);
    }
  });
  it("preserves measured hits and explains that a size change needs new measurements", () => {
    const s = b();
    s.stats.nonCritHit = 1000;
    s.stats.critRate = 50;
    s.stats.attackRate = 2;
    s.targetSizeOverride = "Small";
    const r = calculate(s, c);
    expect(r.expectedHit).toBeCloseTo(r.criticalHit * 0.5 + 500, 5);
    expect(s.stats.nonCritHit).toBe(1000);
    expect(
      r.warnings.some((w) => w.includes("ดาเมจที่วัดเองไม่ปรับตามขนาด")),
    ).toBe(true);
    s.targetSizeOverride = null;
    expect(
      calculate(s, c).warnings.some((w) =>
        w.includes("ดาเมจที่วัดเองไม่ปรับตามขนาด"),
      ),
    ).toBe(false);
  });
});
describe("Divinity Flash, measured damage and legacy build migration", () => {
  it("matches the supplied tooltip coefficients", () => {
    const source = JSON.parse(
      readFileSync("research/normalized/divinity.json", "utf8"),
    );
    expect(FLASH).toEqual({
      bonus: source.implemented.damageIncreasePercent,
      duration: source.implemented.durationSeconds,
      cooldown: source.implemented.cooldownSeconds,
    });
    const light = source.lights.find(
      (x: { skillID: number }) => x.skillID === 21067,
    );
    expect(light.tooltip.en).toContain("10% | 20%");
    expect(light.rawSkill.CoolDown[0] / 1000).toBe(FLASH.cooldown);
  });
  it("migrates old builds without changing their stats or enabling Flash", () => {
    const old = JSON.parse(JSON.stringify(b()));
    delete old.flash;
    const migrated = parseBuild(old);
    expect(migrated.stats).toEqual(old.stats);
    expect(migrated.flash).toEqual(b().flash);
    expect(calculate(migrated, c).dps).toBe(calculate(b(), c).dps);
  });
  it("roundtrips Flash settings and rejects unlocking chance as combat chance", () => {
    const s = b();
    s.flash = {
      ...s.flash,
      enabled: true,
      mode: "average",
      chance: 20,
      uptime: 42,
      applyToMeasured: true,
    };
    expect(parseBuild(JSON.parse(JSON.stringify(s))).flash).toEqual(s.flash);
    expect(() =>
      parseBuild({ ...s, flash: { ...s.flash, chance: 1 } }),
    ).toThrow();
    expect(() =>
      parseBuild({ ...s, flash: { ...s.flash, uptime: 101 } }),
    ).toThrow();
    expect(() =>
      parseBuild({ ...s, flash: { ...s.flash, extraEventsPerSecond: -1 } }),
    ).toThrow();
  });
  it("disabled Flash preserves the original damage regardless of other settings", () => {
    const s = b();
    s.flash.uptime = 100;
    s.flash.applyToMeasured = true;
    const r = calculate(s, c);
    expect(r.flash.multiplier).toBe(1);
    expect(r.flash.uptime).toBe(0);
    expect(r.dps).toBe(calculate(b(), c).dps);
    expect(r.factors.some((f) => f.name.includes("Flash"))).toBe(false);
  });
  it("active Flash applies the provisional independent PvE factor, not Final DMG points", () => {
    const s = b();
    s.flash.enabled = true;
    const r = calculate(s, c),
      base = calculate(b(), c);
    expect(r.criticalHit / base.criticalHit).toBeCloseTo(1.84, 10);
    expect(r.dps / base.dps).toBeCloseTo(1.84, 10);
    expect(r.delta.finalDamageBonus).toBe(0);
    expect(r.flash.criticalWithoutBuff).toBe(base.criticalHit);
    expect(r.flash.criticalWithBuff).toBe(r.criticalHit);
    expect(r.warnings.some((w) => w.includes("ตัวคูณ PvE แยก"))).toBe(true);
  });
  it("manual average uptime interpolates buffed and unbuffed damage", () => {
    const s = b();
    s.flash = { ...s.flash, enabled: true, mode: "average", uptime: 50 };
    const base = calculate(b(), c),
      r = calculate(s, c);
    expect(r.criticalHit / base.criticalHit).toBeCloseTo(1.42, 10);
    expect(r.dps).toBeCloseTo(base.dps * 0.5 + base.dps * 1.84 * 0.5, 4);
    s.flash.uptime = 0;
    expect(calculate(s, c).dps).toBe(base.dps);
  });
  it("estimates renewal uptime with waiting time and both explicit cooldown assumptions", () => {
    const f = {
      ...b().flash,
      enabled: true,
      mode: "average" as const,
      uptimeMode: "estimate" as const,
    };
    expect(flashModel(f, 4).uptime).toBeCloseTo(6 / (12 + 1 / 0.4), 12);
    f.chance = 20;
    expect(flashModel(f, 4).uptime).toBeCloseTo(6 / (12 + 1 / 0.8), 12);
    f.cooldownStarts = "expiry";
    expect(flashModel(f, 4).uptime).toBeCloseTo(6 / (18 + 1 / 0.8), 12);
    expect(flashModel(f, 0).uptime).toBe(0);
  });
  it("never exceeds the cooldown ceiling and counts only explicit extra events", () => {
    const f = {
      ...b().flash,
      enabled: true,
      mode: "average" as const,
      uptimeMode: "estimate" as const,
    };
    expect(flashModel(f, 1e9).uptime).toBeLessThan(0.5);
    f.extraEventsPerSecond = 2;
    expect(flashModel(f, 4).eventRate).toBe(6);
    expect(flashModel(f, 4).uptime).toBeCloseTo(6 / (12 + 1 / 0.6), 12);
  });
  it("does not double-count Flash in measured bird and custom proc damage", () => {
    const s = b();
    s.stats.attackRate = 2;
    s.combat.falcon = true;
    s.combat.falconHit = 1000000;
    s.combat.falconChance = 25;
    s.extraProcs = [
      { id: "a", name: "measured card", damage: 2000, rate: 1, enabled: true },
    ];
    s.flash.enabled = true;
    const r = calculate(s, c);
    expect(r.components.find((x) => x.name === "Falcon / Hawk")?.dps).toBe(
      500000,
    );
    expect(r.components.find((x) => x.name === "measured card")?.dps).toBe(
      2000,
    );
    s.flash.applyToMeasured = true;
    const withMeasured = calculate(s, c);
    expect(
      withMeasured.components.find((x) => x.name === "Falcon / Hawk")?.dps,
    ).toBeCloseTo(920000);
    expect(
      withMeasured.components.find((x) => x.name === "measured card")?.dps,
    ).toBeCloseTo(3680);
  });
  it("scales only the modeled part of mixed crit and measured noncrit attacks by default", () => {
    const s = b();
    s.stats.attackRate = 3;
    s.stats.critRate = 50;
    s.stats.nonCritHit = 1000;
    const base = calculate(s, c);
    s.flash.enabled = true;
    const r = calculate(s, c);
    expect(r.expectedHit).toBeCloseTo(base.criticalHit * 1.84 * 0.5 + 500, 5);
    expect(r.dps).toBeCloseTo(r.expectedHit * 3, 4);
    s.flash.applyToMeasured = true;
    expect(calculate(s, c).dps / base.dps).toBeCloseTo(1.84, 10);
  });
  it("applies Flash to Precision damage while keeping the proc frequency unchanged", () => {
    const s = b();
    s.skillLevels["1512009"] = 1;
    s.combat.precision = true;
    s.combat.precisionUptime = 50;
    s.combat.precisionAttackRate = 2;
    const base = calculate(s, c);
    s.flash.enabled = true;
    const r = calculate(s, c);
    expect(r.dps / base.dps).toBeCloseTo(1.84, 10);
    expect(r.components[0].eventsPerSecond).toBe(
      base.components[0].eventsPerSecond,
    );
    expect(r.flash.eventRate).toBe(base.components.filter((p) => p.id === "normal" || p.id === "precision").reduce((sum,p) => sum + p.eventsPerSecond,0));
    expect(r.components.find((p) => p.id === "precision")?.hit).toBeCloseTo(base.components.find((p) => p.id === "precision")!.hit * 1.84,4);
  });
  it("applies Flash once to experimental client bird and wolf damage", () => {
    const s = b();
    s.combat.falcon = true;
    s.combat.falconModel = "client";
    s.skillLevels["1510122"] = 1;
    s.combat.wolf = true;
    s.combat.wolfModel = "client";
    s.skillLevels["1512004"] = 1;
    const base = calculate(s, c);
    s.flash.enabled = true;
    const r = calculate(s, c);
    for (const name of ["Falcon / Hawk", "Prowling Wolf"]) {
      const before = base.components.find((x) => x.name === name)!.dps;
      expect(before).toBeGreaterThan(0);
      expect(
        r.components.find((x) => x.name === name)!.dps / before,
      ).toBeCloseTo(1.84, 10);
    }
  });
});
describe("reference critical damage and explicit effects", () => {
  it("roundtrips a complete build export without losing settings", () => {
    const s = b();
    s.effects.mysticStacks = 30;
    s.combat.falconHit = 9876;
    expect(
      validateCatalog(parseBuild(JSON.parse(JSON.stringify(s))), c),
    ).toEqual(s);
  });
  it("rejects invalid proc values and mismatched gear on import", () => {
    const s = b();
    s.combat.falconChance = 101;
    expect(() => parseBuild(s)).toThrow();
    s.combat.falconChance = 10;
    s.gear.weapon = s.gear.clothes;
    expect(() => validateCatalog(s, c)).toThrow();
    s.gear.weapon = 1305710;
    s.skillLevels["1512009"] = 999;
    expect(() => validateCatalog(s, c)).toThrow();
  });
  it("applies only target-matching Alberta enchant, in percentage points", () => {
    const s = b();
    const index = c.enchants.findIndex(
      (e) => e.type === "bonusElement" && e.target === "Ghost",
    );
    s.enchants = [{ index, level: 19, awakening: 4, enabled: true }];
    expect(
      calculate(s, c).criticalHit / calculate(b(), c).criticalHit,
    ).toBeCloseTo(1.798, 9);
    s.attackElement = "Fire";
    expect(calculate(s, c).delta.bonusElement).toBeCloseTo(79.8, 9);
    s.targetId = "Phreeoni:160";
    expect(calculate(s, c).delta.bonusElement).toBe(0);
  });
  it("keeps Neutral enchants off Fire arrows", () => {
    const s = b();
    s.attackElement = "Fire";
    s.enchants = [
      {
        index: c.enchants.findIndex((e) => e.type === "elemEnhance"),
        level: 10,
        awakening: 0,
        enabled: true,
      },
    ];
    expect(calculate(s, c).criticalHit).toBe(
      calculate({ ...s, enchants: [] }, c).criticalHit,
    );
  });
  it("Greed checks Undead element rather than race", () => {
    const s = b();
    s.gear.talisman = 3201811;
    s.effects.staticEquipment = true;
    s.targetId = c.targets.find(
      (t) => t.race === "Undead" && t.element !== "Undead",
    )!.id;
    expect(calculate(s, c).delta.bonusElement).toBe(0);
    s.targetId = c.targets.find(
      (t) => t.element === "Undead" && t.race !== "Undead",
    )!.id;
    expect(calculate(s, c).delta.bonusElement).toBe(22);
  });
  it("warns when a card has an unresolved special effect", () => {
    const s = b();
    const card = c.cards.find((x) =>
      x.effects.some((e) => ![1, 3].includes(e.typeId)),
    )!;
    s.cards = [{ id: card.id, slot: "weapon" }];
    expect(calculate(s, c).pendingCards.length).toBeGreaterThan(0);
  });
  it("Ignore Size replaces penalty and cancels size enhancement", () => {
    const s = b();
    const card = c.cards.find((x) => x.effects.some((e) => e.typeId === 3))!;
    s.cards = [{ id: card.id, slot: "weapon" }];
    expect(calculate(s, c).factors.find((f) => f.name === "Size")?.value).toBe(
      1,
    );
  });
  it("handles target Final DMG reduction independently", () => {
    const s = b();
    s.stats.finalDamageReduction = 30;
    expect(
      calculate(s, c).criticalHit / calculate(b(), c).criticalHit,
    ).toBeCloseTo(1 / 1.3, 9);
  });
  it("calculates independent source formula", () => {
    const s = b();
    const t = c.targets.find((t) => t.id === s.targetId)!;
    const x = calculate(s, c);
    const counter = elementCounter(c, "Neutral", t.element, true);
    const expected =
      651600 * 9 * (10 - t.finalPdmgRed) * (counter + 5) * 4.75 * 1.3;
    expect(x.criticalHit).toBeCloseTo(expected, 5);
    expect(x.dps).toBe(x.criticalHit);
  });
  it("does not count base equipment twice", () => {
    const s = b();
    const x = calculate(s, c);
    s.gear.weapon = 0;
    s.gear.clothes = 0;
    s.gear.cloak = 0;
    s.gear.shoes = 0;
    expect(calculate(s, c).criticalHit).toBe(x.criticalHit);
  });
  it("halves only boss elemental advantage", () => {
    const attack = "Fire",
      target = "Earth";
    const raw = elementCounter(c, attack, target, false);
    expect(elementCounter(c, attack, target, true)).toBe(
      raw > 1 ? 1 + (raw - 1) / 2 : raw,
    );
  });
  it("Mystic buffs Neutral only", () => {
    const s = b();
    const base = calculate(s, c);
    s.effects.mysticStacks = 30;
    expect(calculate(s, c).criticalHit).toBeGreaterThan(base.criticalHit);
    s.attackElement = "Fire";
    const buff = calculate(s, c);
    s.effects.mysticStacks = 0;
    expect(calculate(s, c).criticalHit).toBe(buff.criticalHit);
  });
  it("Hurt Mind requires target status", () => {
    const s = b();
    const base = calculate(s, c).criticalHit;
    s.effects.hurtStacks = 10;
    expect(calculate(s, c).criticalHit).toBe(base);
    s.effects.targetDebuffed = true;
    expect(calculate(s, c).criticalHit).toBeGreaterThan(base);
  });
  it("rejects incomplete Vesper", () => {
    const s = b();
    s.effects.vesperStacks = 5;
    const full = calculate(s, c);
    expect(full.criticalHit).toBeGreaterThan(calculate(b(), c).criticalHit);
    s.gear.shoes = 0;
    expect(calculate(s, c).criticalHit).toBe(calculate(b(), c).criticalHit);
    expect(calculate(s, c).warnings.join()).toContain("ยังไม่ครบ");
  });
  it("DEX percent delta reverses existing final DEX percent", () => {
    const s = b();
    const d = emptyDelta();
    d.increaseDex = 10;
    const t = c.targets[0];
    expect(critDamage(s, c, t, d).dex).toBeCloseTo(
      8000 + (8000 * 10) / 129.44,
      8,
    );
  });
  it("race delta only applies when matching target", () => {
    const s = b();
    s.bonusRaceTarget = "Impossible";
    s.stats.bonusRace = 50;
    expect(calculate(s, c).criticalHit).toBe(calculate(b(), c).criticalHit);
  });
  it("measured summons add their own contribution", () => {
    const s = b();
    s.combat.falcon = true;
    s.combat.falconHit = 1000;
    s.combat.falconChance = 25;
    s.stats.attackRate = 4;
    const x = calculate(s, c);
    expect(x.components[1].dps).toBe(1000);
    s.combat.falcon = false;
    expect(x.dps - calculate(s, c).dps).toBeCloseTo(1000, 5);
  });
  it("uses measured noncritical damage and avoids negative procs", () => {
    const s = b();
    s.stats.critRate = 50;
    s.stats.nonCritHit = 100;
    const x = calculate(s, c);
    expect(x.expectedHit).toBe(x.criticalHit * 0.5 + 50);
    s.extraProcs.push({
      id: "x",
      name: "test",
      damage: -5,
      rate: 1,
      enabled: true,
    });
    expect(calculate(s, c).dps).toBe(x.dps);
  });
  it("catalogue resolves confirmed II equipment", () => {
    for (const id of [1305710, 2101641, 2102641, 2103641])
      expect(c.equipment.find((e) => e.id === id)?.improvedLevel).toBe(2);
    expect(c.skills.length).toBe(61);
  });
  it("preserves legacy contradictions instead of marking them passed", () => {
    expect(
      c.audit.cases
        .filter((x) => !x.matchesPublishedPrecision)
        .map((x) => x.id),
    ).toEqual(["T03", "T05"]);
  });
  it("rejects malformed import, infinity, and zero divisor", () => {
    expect(() => parseBuild({})).toThrow();
    const s = b();
    s.stats.atkMultiplier = 0;
    expect(() => parseBuild(s)).toThrow();
    expect(() => calculate(s, c)).toThrow();
    s.stats.atkMultiplier = Infinity;
    expect(() => parseBuild(s)).toThrow();
  });
});
