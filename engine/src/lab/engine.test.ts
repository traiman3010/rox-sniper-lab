import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { baselineSide, compare, defaultSettings } from "./engine";
import { loadTestData } from "./test-data";
import { parseWorkbenchTrial } from "../core/workbench-trials";

const data = loadTestData();
const preset = data.profile.presets.find((p) => p.size === "Large")!;

describe("lab engine over v7 core", () => {
  it("same build, same conditions → Diff 0", () => {
    const s = defaultSettings(data.catalog);
    const r = compare(data, preset, baselineSide(preset), baselineSide(preset), s);
    expect(r.diff).toBe(0);
    expect(r.after.damage.total).toBeGreaterThan(0);
  });
  it("restored saved trial reproduces its recorded v7 result", () => {
    const file = JSON.parse(
      readFileSync("research/workbench-v7-restored-trial-20261017.json", "utf8"),
    );
    const t = parseWorkbenchTrial(file.trial);
    const r = compare(
      data,
      preset,
      baselineSide(preset),
      { ...t, cards: [] },
      t.settings,
    );
    // The file records v7 before Wild Awakening II was applied to Falconry
    // (in-game tooltip, 2026-10-20). Falconry +104% raises both sides.
    expect(file.before.total).toBeCloseTo(11557644930328.283, 3);
    expect(file.after.total).toBeCloseTo(11864381098572.768, 3);
    expect(r.before.damage.total).toBeCloseTo(12066841183013.098, 3);
    expect(r.after.damage.total).toBeCloseTo(12385841780429.857, 3);
    expect(r.diff!).toBeCloseTo(2.6436131260750173, 9);
  });
  it("card swap of a static-stat card projects through the Divinity path", () => {
    const s = defaultSettings(data.catalog);
    const side = baselineSide(preset);
    // Weapon socket 2 is Ice Titan (Final P.DMG +28%): emptying it must lower damage.
    const r = compare(data, preset, side, { ...side, cards: [{ slot: 0, position: 2, id: 0 }] }, s);
    expect(r.after.unsupported).toEqual([]);
    expect(r.diff!).toBeLessThan(0);
  });
});
