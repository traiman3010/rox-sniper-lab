// README §10.5 acceptance points, exercised through the Sniper Lab wrapper.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { baselineSide, compare, defaultSettings, divinityIntIncrease, type Side } from "./engine";
import { loadTestData } from "./test-data";

const data = loadTestData();
const L = data.profile.presets.find((p) => p.size === "Large")!;
const s = defaultSettings(data.catalog);
const base = baselineSide(L);
const withChanges = (c: Partial<Side["changes"]>): Side => ({ ...base, changes: { ...base.changes, ...c } });
const row = (r: ReturnType<typeof compare>, side: "before" | "after", id: string) =>
  r[side].damage.rows.find((x) => x.id === id)!;

describe("§10.5 through the lab engine", () => {
  it("Crit DMG: birds and Warg respond once; proc counts unchanged", () => {
    const r = compare(data, L, base, withChanges({ crit: 10 }), s);
    for (const id of ["bird", "wolf", "wolf:bite", "nature:blitz", "normal"]) {
      expect(row(r, "after", id).hit).toBeGreaterThan(row(r, "before", id).hit);
      expect(row(r, "after", id).count).toBeCloseTo(row(r, "before", id).count, 9);
    }
  });
  it("DEX change recomputes bird damage (power 1.8 path), not a cached hit", () => {
    const r = compare(data, L, base, withChanges({ finalDex: 1000 }), s);
    expect(row(r, "after", "bird").hit / row(r, "before", "bird").hit).toBeGreaterThan(1.01);
  });
  it("Enchant tier drop recomputes the whole set (IX → VIII)", () => {
    const picks = structuredClone(base.enchantPicks);
    const weapon = picks.find((p) => p.slot === 0)!;
    weapon.lines = weapon.lines.map((l) => ({ ...l, level: Math.max(1, l.level - 5) }));
    const r = compare(data, L, base, { ...base, enchantPicks: picks }, s);
    expect(r.after.enchant.trialTier).toBeLessThan(r.after.enchant.baseTier);
    expect(r.after.notes.some((n) => new RegExp(`ปลุกพลัง Enchant 9 → ${r.after.enchant.trialTier}`).test(n))).toBe(true);
    // Every slot's contribution is rescaled, so unchanged slots' stats move too.
    expect(Object.keys(r.after.enchant.rawDelta).length).toBeGreaterThan(1);
  });
  it("Increase INT of the base comes from equipped Divinity (Large 16%), overridable", () => {
    expect(divinityIntIncrease(L)).toBe(16);
    const r = compare(data, L, base, withChanges({ finalInt: 100 }), s);
    expect(r.diff!).toBeGreaterThan(0);
  });
  it("Reaper: keeping the piece adds nothing; removing it subtracts the permanent 5", () => {
    const slot = base.uids.findIndex((uid) => uid === "1504");
    const other = data.profile.ownedRunes.find(
      (r) =>
        r.uid !== "1504" &&
        !r.attributes?.some((a) => a.attrId === 4 || a.attrId === 308) &&
        data.divinity.types.find((t) => t.id === r.static_id)?.part === slot + 1,
    )!;
    const same = compare(data, L, base, base, s);
    expect(same.after.stats.bonusRace).toBe(same.before.stats.bonusRace);
    const r = compare(data, L, base, { ...base, uids: base.uids.map((u, i) => (i === slot ? other.uid : u)) }, s);
    expect(r.after.notes.some((n) => /Reaper ถาวร.*-5/.test(n))).toBe(true);
  });
  it("no auto-save: evaluating never mutates the loaded profile", () => {
    const before = JSON.stringify(data.profile);
    compare(data, L, base, withChanges({ finalDex: 100, crit: 5 }), { ...s, trueSight: true });
    expect(JSON.stringify(data.profile)).toBe(before);
  });
  it("copied data files are byte-identical to the original tree (read-only check)", () => {
    const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
    // local-character.json is the app's own baseline and changes on Sync; its
    // first pre-Sync version is kept in research/character-sync-history.
    // preset-measurements.json grows with each in-game probe the owner runs (14 Dec 2026: Small):
    // the original rows must still be there unchanged; new rows may follow.
    for (const f of readdirSync("../../public/data"))
      if (f === "preset-measurements.json") {
        const rows = (p: string) => JSON.parse(readFileSync(p, "utf8")).rows as unknown[];
        const mine = rows(`../data/${f}`);
        for (const r of rows(`../../public/data/${f}`)) expect(mine, f).toContainEqual(r);
      } else if (f !== "local-character.json")
        expect(sha(`../data/${f}`), f).toBe(sha(`../../public/data/${f}`));
    const first = readdirSync("research/character-sync-history").sort()[0];
    if (first)
      expect(sha(`research/character-sync-history/${first}/previous-character.json`)).toBe(
        sha("../../public/data/local-character.json"),
      );
    else expect(sha("../data/local-character.json")).toBe(sha("../../public/data/local-character.json"));
    expect(sha("references/arang-v3.01.xlsx")).toBe(
      "3a568506e408711f4d06456f0fea210510869591be74e05ba90af8dc8ff08a45",
    );
  });
});
