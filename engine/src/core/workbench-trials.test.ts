import { describe, it, expect } from "vitest";
import {
  parseWorkbenchTrial,
  readWorkbenchTrials,
  TRIALS_KEY,
} from "./workbench-trials";
import { emptyTrialChanges } from "./large-workbench";
const trial = () => ({
  version: 2,
  id: "test",
  name: "Large A",
  source: "s",
  characterUid: "4611686018427387905",
  uids: ["1", "2", "3", "4", "5", "6", "7", "8"],
  changes: emptyTrialChanges(),
  settings: {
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
    buffsBoth: true,
  },
  enchantPicks: [],
  enchantOptions: {
    baseTier: 9,
    autoTier: true,
    trialTier: 9,
    weaponWeight: 1,
    otherWeight: 1,
  },
});
describe("isolated named trials", () => {
  it("keeps old saved trials readable and preserves the selected buff mode in new exports", () => {
    const old = trial();
    expect(parseWorkbenchTrial(old).settings.buffMode).toBeUndefined();
    expect(
      parseWorkbenchTrial({
        ...old,
        settings: { ...old.settings, buffMode: "active" },
      }).settings.buffMode,
    ).toBe("active");
    expect(
      parseWorkbenchTrial({
        ...old,
        settings: { ...old.settings, buffMode: "sheet-average" },
      }).settings.buffMode,
    ).toBe("sheet-average");
    expect(() =>
      parseWorkbenchTrial({
        ...old,
        settings: { ...old.settings, buffMode: "unknown" },
      }),
    ).toThrow();
  });
  it("preserves exact large UID strings through JSON and never writes storage on read", () => {
    const t = parseWorkbenchTrial(JSON.parse(JSON.stringify(trial())));
    expect(t.characterUid).toBe("4611686018427387905");
    const keys: string[] = [];
    expect(
      readWorkbenchTrials({
        getItem: (k) => {
          keys.push(k);
          return JSON.stringify([t]);
        },
      }),
    ).toEqual([t]);
    expect(keys).toEqual([TRIALS_KEY]);
  });
  it("retains an explicit INT multiplier and preserves unknown in old trials", () => {
    const t = trial();
    expect(parseWorkbenchTrial(t).settings.intIncreasePercent).toBeUndefined();
    expect(
      parseWorkbenchTrial({
        ...t,
        settings: { ...t.settings, intIncreasePercent: 16 },
      }).settings.intIncreasePercent,
    ).toBe(16);
    expect(
      parseWorkbenchTrial({
        ...t,
        settings: { ...t.settings, intIncreasePercent: 0 },
      }).settings.intIncreasePercent,
    ).toBe(0);
    expect(() =>
      parseWorkbenchTrial({
        ...t,
        settings: { ...t.settings, intIncreasePercent: -100 },
      }),
    ).toThrow();
  });
  it("rejects malformed cadence, duplicate items and duplicate trial ids", () => {
    const a = trial();
    a.settings.attackRate = -1;
    expect(() => parseWorkbenchTrial(a)).toThrow();
    const b = trial();
    b.uids[0] = b.uids[1];
    expect(() => parseWorkbenchTrial(b)).toThrow();
    expect(() =>
      readWorkbenchTrials({
        getItem: () => JSON.stringify([trial(), trial()]),
      }),
    ).toThrow("รหัส");
  });
});
