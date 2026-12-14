import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadTestData } from "./test-data";
import { deriveModel, makeAnchor, withDerivedModels, type MultiplierAnchor } from "./multipliers";
import { baselineSide, compare, defaultSettings } from "./engine";

const data = loadTestData();
const large = data.profile.presets.find((p) => p.size === "Large")!;
const FILE = "../data/multiplier-anchor.json";

describe("derived multipliers", () => {
  it("anchor file matches the calibrated Large snapshot", () => {
    const anchor = makeAnchor(data, large);
    if (!existsSync(FILE) || process.env.WRITE_ANCHOR) writeFileSync(FILE, JSON.stringify(anchor, null, 1));
    expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(anchor);
  });
  it("anchor derived onto itself is the identity", () => {
    const d = deriveModel(data, large, makeAnchor(data, large));
    expect(d.atkBucket).toBe(large.percentCalibration!.conditionalStatModel.atkBucket);
    expect(d.check.dexPredicted).toBeCloseTo(d.check.dexActual, 6);
  });
  it("Med/Small cross-check on the pre-Spirit-reset captures (same era as the anchor)", () => {
    const anchor: MultiplierAnchor = JSON.parse(readFileSync(FILE, "utf8"));
    // The original 14 Oct profile (before the first Sync) is the anchor's era.
    const first = readdirSync("research/character-sync-history").sort()[0];
    const original = first
      ? JSON.parse(readFileSync(`research/character-sync-history/${first}/previous-character.json`, "utf8"))
      : data.profile;
    for (const size of ["Medium", "Small"]) {
      const p = original.presets.find((x: { size: string }) => x.size === size)!;
      const d = deriveModel({ ...data, profile: original }, p, anchor);
      expect(Math.abs(d.check.dexPredicted / d.check.dexActual - 1)).toBeLessThan(0.001);
      expect(Math.abs(d.check.patkPredicted / d.check.patkActual - 1)).toBeLessThan(0.02);
    }
  });
  it("Med/Small run through the same engine; same build → Diff 0", () => {
    const anchor: MultiplierAnchor = JSON.parse(readFileSync(FILE, "utf8"));
    const lab = { ...data, profile: withDerivedModels(data, anchor).profile };
    for (const [size, target] of [["Medium", "Doppelganger:160"], ["Small", "Mistress:160"]]) {
      const p = lab.profile.presets.find((x) => x.size === size)!;
      const s = defaultSettings(data.catalog, target);
      const r = compare(lab, p, baselineSide(p), baselineSide(p), s);
      expect(r.diff).toBe(0);
      expect(r.after.damage.total).toBeGreaterThan(0);
      const dex = compare(lab, p, baselineSide(p), { ...baselineSide(p), changes: { ...baselineSide(p).changes, finalDex: 100 } }, s);
      expect(dex.diff!).toBeGreaterThan(0);
    }
  });
});

describe("measured preset multipliers", () => {
  it("a measurement bound to the exact baseline replaces the derived model", () => {
    const anchor: MultiplierAnchor = JSON.parse(readFileSync(FILE, "utf8"));
    const rows = JSON.parse(readFileSync("../data/preset-measurements.json", "utf8")).rows;
    const { profile, derived } = withDerivedModels(data, anchor, rows);
    for (const m of rows) {
      const p = profile.presets.find((x) => x.size === m.size)!;
      if (p.timestampUtc !== m.baselineTimestampUtc) continue;
      expect(derived[m.size].measured).toBeTruthy();
      expect(p.percentCalibration!.conditionalStatModel.dexBucket).toBe(m.dexBucket);
      // Reproduce the probe: +8% Increase DEX from DEX 11203 must give 11558.
      const pred = (m.readings.dexBefore / m.dexBucket) * (m.dexBucket + m.deltas.increaseDex);
      expect(Math.floor(pred + 1e-9)).toBe(m.readings.dexAfter);
    }
  });
});
