import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import type { CharacterReview } from "./character-profile";
import {
  originalEnchants,
  defaultEnchantOptions,
  projectEnchants,
  enchantTier,
  type EnchantCatalog,
} from "./workbench-enchant";
const read = (s: string) =>
  JSON.parse(readFileSync(s === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${s}.json`, "utf8"));
const fixture = () => {
  const profile = read("local-character") as CharacterReview,
    preset = profile.presets.find((p) => p.size === "Large")!,
    catalog = read("workbench-enchants") as EnchantCatalog;
  return {
    profile,
    preset,
    catalog,
    picks: originalEnchants(preset),
    options: defaultEnchantOptions(preset),
  };
};
describe("source-bound Enchant changes", () => {
  it("allows auto-tier upgrades as well as downgrades when all eight slots qualify", () => {
    const f = fixture();
    f.picks = f.picks.map((p) => ({
      ...p,
      lines: p.lines.map((l) => ({ ...l, level: 15 })),
    }));
    expect(
      projectEnchants(f.profile, f.preset, f.catalog, f.picks, f.options)
        .trialTier,
    ).toBe(10);
  });
  it("preserves the historical panel with zero delta and counts two occupied weapon slots only for criteria", () => {
    const f = fixture(),
      source = JSON.stringify(f.profile);
    const p = projectEnchants(
      f.profile,
      f.preset,
      f.catalog,
      f.picks,
      f.options,
    );
    expect(p.rawDelta).toEqual({});
    expect(p.trialTier).toBe(9);
    expect(p.changed).toBe(false);
    expect(JSON.stringify(f.profile)).toBe(source);
  });
  it("lower weapon sum39 reduces IX to VIII and changes other-slot contributions", () => {
    const f = fixture();
    f.picks[0].lines = f.picks[0].lines.map((l) => ({ ...l, level: 13 }));
    const p = projectEnchants(
      f.profile,
      f.preset,
      f.catalog,
      f.picks,
      f.options,
    );
    expect(p.eligibleTier).toBe(8);
    expect(p.trialTier).toBe(8);
    expect(Object.keys(p.rawDelta).length).toBeGreaterThan(2);
    expect(p.notes.join()).toContain("ทุกช่อง");
  });
  it("rejects cross-slot lines and fictitious activation above eligibility", () => {
    const f = fixture();
    const illegal = f.catalog.entries.find(
      (e) => !e.equipmentTypes.includes(305),
    )!;
    f.picks[0].lines[0] = { id: illegal.id, level: 1 };
    expect(() =>
      projectEnchants(f.profile, f.preset, f.catalog, f.picks, f.options),
    ).toThrow();
    f.picks = originalEnchants(f.preset);
    f.picks[0].lines = f.picks[0].lines.map((l) => ({ ...l, level: 13 }));
    expect(() =>
      projectEnchants(f.profile, f.preset, f.catalog, f.picks, {
        ...f.options,
        autoTier: false,
        trialTier: 9,
      }),
    ).toThrow("สูงกว่า");
  });
  it("groups lines before rounding and keeps raw totals inspectable", () => {
    const f = fixture();
    const entry = f.catalog.entries.find(
      (e) => e.attrId === 4 && e.equipmentTypes.includes(305) && e.levels["1"],
    )!;
    entry.levels["1"].rawValue = 2.5; // Synthetic rounding boundary, not a new catalog value.
    f.picks[0].lines = Array.from({ length: 3 }, () => ({
      id: entry.id,
      level: 1,
    }));
    const p = projectEnchants(f.profile, f.preset, f.catalog, f.picks, {
      ...f.options,
      autoTier: false,
      trialTier: 0,
    });
    expect(p.afterRaw[4]).toBe(7.5);
    expect(p.after[4]).toBe(7);
    expect(p.rawDelta[4]).toBe(7);
    expect(p.notes.join()).toContain("ไม่ปัดแยกบรรทัด");
  });
  it("uses only the highest qualifying tier and preserves partial first tiers", () => {
    expect(
      enchantTier([
        {
          slot: 0,
          lines: [
            { id: 1, level: 6 },
            { id: 1, level: 6 },
            { id: 1, level: 6 },
          ],
        },
      ]),
    ).toBe(1);
  });
});
