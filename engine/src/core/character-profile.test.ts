import { describe, expect, it } from "vitest";
import {
  validateCharacterReview,
  type CharacterReview,
} from "./character-profile";
import { readFileSync } from "node:fs";

function fixture(): CharacterReview {
  const runes = Array.from({ length: 8 }, (_, i) => ({
    uid: String(i + 1),
    slot: i + 1,
    static_id: 104,
    level: 7,
    light: false,
    name: null,
    deputyAttributeIds: [30005, 30005],
    labels: [],
  }));
  return {
    format: "rox-character-review-v1",
    characterUid: "4611800000000000001",
    level: 160,
    job: 1513,
    catalogBaseline: "test",
    loadedCatalogVersionVerified: false,
    inventoryCounts: {
      divinity: 8,
      equipmentRecords: 0,
      itemPropRecords: 0,
      enchantCards: 0,
    },
    sources: [],
    limitations: [],
    ownedRunes: runes,
    bagCards: [],
    presets: (["Small", "Medium", "Large"] as const).map((size, index) => ({
      size,
      name: size,
      planIndex: index,
      characterUid: "4611800000000000001",
      timestampUtc: "2026-10-14T02:00:00Z",
      temporaryBuffsAbsentDeclaredByUser: true,
      stats: [
        {
          id: 5,
          key: "dexterity",
          name: { en: "DEX", th: "DEX" },
          raw: 1000 + index,
          value: 1000 + index,
          percentage: false,
          inverse: false,
        },
      ],
      gear: [],
      runes: structuredClone(runes),
      skills: [],
      buffIds: null,
      panelMissingNames: ["physic_dps_increase"],
      shadow: {
        selection: {},
        progress: null,
        common: null,
        effectiveLevelsVerified: false,
      },
    })),
  };
}
describe("actual character review", () => {
  it("validates actual Enchant progress and rejects a stale mounted-card binding", () => {
    const actual = JSON.parse(
      readFileSync("research/fixtures/local-character-20261014.json", "utf8"),
    ) as CharacterReview;
    const large = validateCharacterReview(actual).presets.find(
      (p) => p.size === "Large",
    )!;
    expect(large.enchantAwakeningReview?.highestEligibleTier?.tier).toBe(9);
    expect(large.enchantAwakeningReview?.nextTier?.passingCount).toBe(2);
    expect(large.enchantAwakeningReview?.activeEquipExtra).toBeNull();
    large.enchantAwakeningReview!.slotTotals[0].enchantCardUid = "123";
    expect(() => validateCharacterReview(actual)).toThrow("ปลุกพลัง Enchant");
  });
  it("preserves separate panel baselines, exact UID strings and repeated deputy IDs", () => {
    const input = fixture();
    const result = validateCharacterReview(input);
    expect(result.characterUid).toBe("4611800000000000001");
    expect(result.presets.map((p) => p.stats[0].value)).toEqual([
      1000, 1001, 1002,
    ]);
    expect(result.ownedRunes[0].deputyAttributeIds).toEqual([30005, 30005]);
    expect(result.presets[0].panelMissingNames).toContain(
      "physic_dps_increase",
    );
  });
  it("rejects a preset captured from another character", () => {
    const input = fixture();
    input.presets[1].characterUid = "4611800000000000002";
    expect(() => validateCharacterReview(input)).toThrow("คนละตัวละคร");
  });
  it("rejects duplicate size baselines", () => {
    const input = fixture();
    input.presets[1].size = "Small";
    expect(() => validateCharacterReview(input)).toThrow("ฐานแยก");
  });
  it("rejects reused rune UID across equipped slots", () => {
    const input = fixture();
    input.presets[0].runes[1].uid = "1";
    expect(() => validateCharacterReview(input)).toThrow("Divinity");
  });
  it("rejects equipped runes missing from owned inventory", () => {
    const input = fixture();
    input.presets[2].runes[0].uid = "99";
    expect(() => validateCharacterReview(input)).toThrow("Divinity");
  });
  it("rejects nonfinite stats instead of displaying a precise invalid value", () => {
    const input = fixture();
    input.presets[0].stats[0].value = NaN;
    expect(() => validateCharacterReview(input)).toThrow("สแตท");
  });
  it("keeps backup Enchant separate and rejects foreign or duplicate library UIDs", () => {
    const input = fixture();
    input.inventoryCounts.enchantCards = 1;
    input.enchantLibrary = {
      source: { file: "snapshot", sha256: "hash", timestampUtc: "now" },
      characterUid: input.characterUid,
      bagSynced: true,
      count: 1,
      appliedToCalculator: false,
      slotRulesVerifiedByClientCode: true,
      limitations: [],
      records: [
        {
          uid: "108448040938422309",
          equipmentType: 305,
          eligibleSlots: [0, 1],
          occupiesAllSlots: true,
          usedBy: [],
          backupsApplied: false,
          activeLines: Array.from({ length: 3 }, (_, i) => ({
            position: i + 1,
            id: 0,
            level: 0,
            libraryId: 0,
            libraryName: null,
            empty: true,
            resolved: false,
            attrId: null,
            name: null,
            rawValue: null,
            displayValue: null,
            percentage: false,
            inverse: false,
            awakeningIncluded: false as const,
          })),
          backupLines: Array.from({ length: 3 }, (_, i) => ({
            position: i + 1,
            id: 0,
            level: 0,
            libraryId: 0,
            libraryName: null,
            empty: true,
            resolved: false,
            attrId: null,
            name: null,
            rawValue: null,
            displayValue: null,
            percentage: false,
            inverse: false,
            awakeningIncluded: false as const,
          })),
        },
      ],
    };
    expect(
      validateCharacterReview(input).enchantLibrary?.records[0].backupsApplied,
    ).toBe(false);
    input.enchantLibrary.characterUid = "4611800000000000002";
    expect(() => validateCharacterReview(input)).toThrow("Enchant");
    input.enchantLibrary.characterUid = input.characterUid;
    input.enchantLibrary.records.push(
      structuredClone(input.enchantLibrary.records[0]),
    );
    input.enchantLibrary.count = 2;
    expect(() => validateCharacterReview(input)).toThrow("Enchant");
  });
});
