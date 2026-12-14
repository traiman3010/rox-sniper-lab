// The live, synced baseline (public/data/local-character.json) must load and
// run for every preset exactly as the app does it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateCharacterReview } from "../core/character-profile";
import { withDerivedModels } from "./multipliers";
import { loadTestData } from "./test-data";
import { baselineSide, compare, defaultSettings } from "./engine";

const data = loadTestData();
const live = validateCharacterReview(JSON.parse(readFileSync("../data/local-character.json", "utf8")));
const { profile, derived } = withDerivedModels(
  { ...data, profile: live },
  JSON.parse(readFileSync("../data/multiplier-anchor.json", "utf8")),
  JSON.parse(readFileSync("../data/preset-measurements.json", "utf8")).rows,
);
const lab = { ...data, profile };
const targets = { Large: "Phreeoni:160", Medium: "Doppelganger:160", Small: "Mistress:160" } as const;

describe("live baseline", () => {
  for (const size of ["Large", "Medium", "Small"] as const)
    it(`${size}: loads, same build → Diff 0, DEX +100 positive, DEX model within 0.1% of its panel`, () => {
      const p = profile.presets.find((x) => x.size === size)!;
      const s = defaultSettings(data.catalog, targets[size]);
      expect(compare(lab, p, baselineSide(p), baselineSide(p), s).diff).toBe(0);
      const d = compare(lab, p, baselineSide(p), { ...baselineSide(p), changes: { ...baselineSide(p).changes, finalDex: 100 } }, s);
      expect(d.diff!).toBeGreaterThan(0);
      const m = derived[size];
      if (m && !m.measured)
        expect(Math.abs(m.check.dexPredicted / m.check.dexActual - 1)).toBeLessThan(0.001);
    });
});
