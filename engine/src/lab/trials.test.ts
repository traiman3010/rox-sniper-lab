import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { importTrials, makeTrial, parseLabTrial, sideOf } from "./trials";
import { baselineSide, compare, defaultSettings } from "./engine";
import { loadTestData } from "./test-data";

const data = loadTestData();
const preset = data.profile.presets.find((p) => p.size === "Large")!;
const fallback = { settings: defaultSettings(data.catalog), side: baselineSide(preset) };

describe("trials", () => {
  it("imports the old v2 export and keeps the 8 QA fields", () => {
    const file = JSON.parse(readFileSync("research/workbench-v7-restored-trial-20261017.json", "utf8"));
    const [t] = importTrials(file, fallback);
    for (const k of ["name", "source", "characterUid", "uids", "changes", "settings", "enchantPicks", "enchantOptions"] as const)
      expect(t[k]).toEqual(file.trial[k]);
    const r = compare(data, preset, baselineSide(preset), sideOf(t), t.settings);
    // Was 2.653967742507657 before Wild Awakening II (Falconry +104%).
    expect(r.diff!).toBeCloseTo(2.6436131260750173, 9);
  });
  it("round-trips a lab trial with card swaps", () => {
    const side = { ...baselineSide(preset), cards: [{ slot: 0, position: 2, id: 0 }] };
    const t = makeTrial("x", "Large", preset.timestampUtc, data.profile.characterUid, side, fallback.settings);
    expect(parseLabTrial(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });
});
