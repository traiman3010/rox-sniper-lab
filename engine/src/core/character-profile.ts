import type { Localized, TargetSize } from "./types";

export interface CharacterStat {
  id: number;
  key: string;
  name: Localized;
  raw: number;
  value: number;
  percentage: boolean;
  inverse: boolean;
  decimals?: number;
}
export interface CapturedCard {
  id: number;
  name: Localized | null;
  catalogFound: boolean;
  position?: number;
}
export interface CapturedRune {
  uid: string;
  static_id: number;
  level: number;
  light: boolean;
  name: Localized | null;
  deputyAttributeIds: number[];
  labels: number[];
  slot?: number;
  part?: number;
  labelNames?: Localized[];
  lightName?: Localized | null;
  attributes?: {
    attrId: number;
    name: Localized;
    displayValue: number;
    isPercentage: boolean;
    rawValue?: number;
  }[];
}
export interface CapturedGear {
  uid: string;
  slot: number;
  slotName: string;
  id: number;
  name: Localized | null;
  refine: number | null;
  upgrade: number | null;
  cards: CapturedCard[];
  extraCards: CapturedCard[];
  cardsSource?: string;
  enchant: null | {
    uid: string;
    enchantmentId: number[];
    enchantmentLevel: number[];
    attributes?: {
      id: number;
      level: number;
      name: Localized | null;
      value: number | null;
      percentage: boolean;
    }[];
  };
}
export interface CharacterPreset {
  size: TargetSize;
  name: string;
  planIndex: number;
  characterUid: string;
  timestampUtc: string;
  level?: number;
  job?: number;
  temporaryBuffsAbsentDeclaredByUser: boolean;
  stats: CharacterStat[];
  equipmentSynchronized?: boolean;
  gear: CapturedGear[];
  runes: CapturedRune[];
  skills: { id: number; name: Localized | null; level: number; job: number }[];
  effectiveSkills?: null | {
    captureScope: string;
    laterSavedPlanRecord: boolean;
    timestampUtc: string;
    source: { file: string; sha256: string };
    extraSkillCount: number;
    rows: {
      skillId: number;
      name: Localized | null;
      learnedLevel: number | null;
      extraMapLevel: number | null;
      derivedLevel: number;
      levelSource: string;
      catalogMaxLevel: number;
      rawMapLevelExceedsCatalogMax: boolean;
      runtimeReconciled: boolean;
      serverDamageVerified: boolean;
    }[];
  };
  calibration?: null | {
    appliedToCalculator: false;
    applicableToOtherPresets: false;
    limitations: string[];
    measurements: {
      kind: "flatDex" | "flatAtk";
      status: string;
      rawDelta: number;
      dexDelta: number;
      patkDelta: number;
      fromRuneUid: string;
      toRuneUid: string;
      measuredPanelSlope: number | null;
      strictSingleVariable: boolean;
      atkPerFinalDex: number | null;
      readings: { phase: string; dex: number; patk: number }[];
      controls: {
        repeatFullStateMatches: boolean;
        originalFullStateRestored: boolean;
        repeatObservedDrift?: { field: string; from: unknown; to: unknown }[];
        restorationObservedDrift?: {
          field: string;
          from: unknown;
          to: unknown;
        }[];
        extraSkillChanges: {
          skillId: number;
          from: number | null;
          to: number | null;
        }[];
      };
      limitations: string[];
    }[];
  };
  percentCalibration?: null | {
    conditionalStatModel: {
      atkBucket: number;
      dexBucket: number;
      dexAtkCoefficient: number;
      basis: string;
      scope: string;
      canonicalPropertiesRecovered: false;
    };
    referenceSource: { file: string; sha256: string; timestampUtc: string };
    limitations: string[];
    appliedToCalculator: false;
    originalGearRestoration: {
      fullRawStateMatches: boolean;
      attackAndBuildStateMatches: boolean;
      observedRegenerationDrift: { field: string; from: number; to: number }[];
    };
    measurements: {
      kind: "atkPercent" | "dexPercent";
      rawPercentDelta: number;
      fromRuneUid: string;
      toRuneUid: string;
      dexDelta: number;
      patkDelta: number;
      normalizedPanelBase: number;
      conditionalBucketAtA: number;
      controls: {
        fullRawStateMatches: boolean;
        attackAndBuildStateMatches: boolean;
        observedRegenerationDrift: {
          field: string;
          from: number;
          to: number;
        }[];
      };
      readings: { phase: string; dex: number; patk: number }[];
    }[];
  };
  enchantAwakeningReview?: null | EnchantAwakeningReview;
  buffIds: number[] | null;
  panelMissingNames: string[];
  shadow: {
    selection: { weaponId?: number; slots?: Record<string, number> };
    effectiveLevelsVerified: boolean;
    derivedNodes?: {
      additionId: number;
      skillId: number;
      name: Localized;
      baseLevel: number;
      extraLevelsFromCards: number;
      cap: number;
      derivedLevel: number;
      contributionCardIds: number[];
      effectDescription: Localized;
      verifiedByClientCode: boolean;
      runtimeReconciled: boolean;
    }[];
    progress: null | {
      shadow_weapon_addition_group_list: {
        shadow_weapon_addition_list: {
          addition_id: number;
          addition_level: number;
        }[];
      }[];
    };
    common: null | { level: number };
  };
}
export interface CharacterReview {
  format: "rox-character-review-v1";
  characterUid: string;
  level: number;
  job: number;
  catalogBaseline: string;
  loadedCatalogVersionVerified: boolean;
  inventoryCounts: {
    divinity: number;
    equipmentRecords: number;
    itemPropRecords: number;
    enchantCards: number;
  };
  presets: CharacterPreset[];
  ownedRunes: CapturedRune[];
  bagCards: (CapturedCard & { uid: string; amount: number | null })[];
  enchantLibrary?: null | {
    source: { file: string; sha256: string; timestampUtc: string };
    characterUid: string;
    bagSynced: boolean;
    count: number;
    appliedToCalculator: false;
    slotRulesVerifiedByClientCode: boolean;
    limitations: string[];
    records: {
      uid: string;
      equipmentType: number;
      eligibleSlots: number[] | null;
      occupiesAllSlots: boolean | null;
      activeLines: CapturedEnchantLine[];
      backupLines: CapturedEnchantLine[];
      backupsApplied: false;
      usedBy: {
        preset: string;
        size: TargetSize;
        slot: number;
        slotName: string;
        gearName: Localized | null;
        presetTimestampUtc: string;
      }[];
    }[];
  };
  panelSemantics?: {
    finalBeforeTemporaryBuffs: boolean;
    includedAwakenings: string[];
    source: string;
  };
  sources: { file: string; sha256: string }[];
  limitations: string[];
}
export interface CapturedEnchantLine {
  position: number;
  id: number;
  level: number;
  libraryId: number;
  libraryName: string | null;
  city?: Localized | null;
  empty: boolean;
  resolved: boolean;
  attrId: number | null;
  name: Localized | null;
  rawValue: number | null;
  displayValue: number | null;
  percentage: boolean;
  inverse: boolean;
  awakeningIncluded: false;
}
export interface EnchantTier {
  resonateId: number;
  tier: number;
  minimumLevelSum: number;
  requiredCount: number;
  passingSlots: number[];
  passingCount: number;
  condition1040Eligible: boolean;
  displayCriteriaEligible: boolean;
  equipExtra: number;
  actualActive: null;
}
export interface EnchantAwakeningReview {
  source: { file: string; sha256: string; timestampUtc: string };
  reviewSource: { file: string; sha256: string };
  characterUid: string;
  planName: string;
  planIndex: number;
  size: TargetSize;
  canonicalSha256: string;
  slotTotals: {
    slot: number;
    storedPlanSlot: number;
    gearUid: string;
    enchantCardUid: string;
    activeLevels: number[];
    levelSum: number;
    isSecondOccupiedSlot: boolean;
  }[];
  thresholds: EnchantTier[];
  highestEligibleTier: EnchantTier | null;
  nextTier:
    | null
    | (EnchantTier & {
        slotDeficits: {
          slot: number;
          enchantCardUid: string;
          currentLevelSum: number;
          requiredLevelSum: number;
          missingTotalLineLevels: number;
        }[];
      });
  serverActiveTier: null;
  activeEquipExtra: null;
  displayRuleClientVerified: boolean;
  appliedToCalculator: false;
  limitations: string[];
}
export const profileSizeNames: Record<TargetSize, string> = {
  Small: "ขนาดเล็ก",
  Medium: "ขนาดกลาง",
  Large: "ขนาดใหญ่",
};
export function profileName(
  name: Localized | null | undefined,
  id: string | number,
) {
  return name?.th || name?.en || String(id);
}
export function profileStat(preset: CharacterPreset, id: number) {
  return preset.stats.find((s) => s.id === id)?.value;
}
/** Reviews stay independent of calculator and Divinity localStorage. */
export function validateCharacterReview(
  input: CharacterReview,
): CharacterReview {
  const uid = (s: string) =>
    typeof s === "string" &&
    /^[1-9]\d{0,19}$/.test(s) &&
    BigInt(s) <= 18446744073709551615n;
  if (
    input?.format !== "rox-character-review-v1" ||
    !uid(input.characterUid) ||
    input.presets?.length !== 3
  )
    throw Error("ข้อมูลตัวละครหรือจำนวน preset ไม่ถูกต้อง");
  if (
    new Set(input.presets.map((p) => p.size)).size !== 3 ||
    input.presets.some((p) => !["Small", "Medium", "Large"].includes(p.size))
  )
    throw Error("ต้องมีฐานแยกสำหรับเล็ก กลาง และใหญ่");
  if (
    !Array.isArray(input.ownedRunes) ||
    input.ownedRunes.length > 4096 ||
    input.ownedRunes.some((r) => !uid(r.uid))
  )
    throw Error("UID ในคลัง Divinity ไม่ถูกต้อง");
  const owned = new Set(input.ownedRunes.map((r) => r.uid));
  if (owned.size !== input.ownedRunes.length) throw Error("UID Divinity ซ้ำ");
  const library = input.enchantLibrary;
  if (library) {
    if (
      library.characterUid !== input.characterUid ||
      !library.bagSynced ||
      library.count !== library.records.length ||
      library.count !== input.inventoryCounts.enchantCards ||
      library.records.length > 4096 ||
      new Set(library.records.map((r) => r.uid)).size !==
        library.records.length ||
      library.records.some((r) => !uid(r.uid))
    )
      throw Error("คลัง Enchant ไม่ตรงกับตัวละครหรือมี UID ซ้ำ");
    if (
      library.records.some((r) =>
        [r.activeLines, r.backupLines].some(
          (lines) =>
            lines.length !== 3 ||
            lines.some(
              (line, i) =>
                line.position !== i + 1 ||
                ![line.id, line.level, line.libraryId].every(
                  (n) => Number.isSafeInteger(n) && n >= 0,
                ) ||
                (line.resolved &&
                  (line.rawValue === null ||
                    line.displayValue === null ||
                    !Number.isFinite(line.rawValue) ||
                    !Number.isFinite(line.displayValue))),
            ),
        ),
      )
    )
      throw Error("บรรทัด Enchant ไม่ครบหรือค่าที่ถอดได้ไม่ถูกต้อง");
  }
  for (const p of input.presets) {
    if (p.characterUid !== input.characterUid)
      throw Error("preset เป็นของคนละตัวละคร");
    if (
      !Array.isArray(p.stats) ||
      p.stats.length > 512 ||
      p.stats.some((s) => !Number.isFinite(s.raw) || !Number.isFinite(s.value))
    )
      throw Error("สแตทตัวละครไม่ถูกต้อง");
    if (new Set(p.stats.map((s) => s.id)).size !== p.stats.length)
      throw Error("สแตทซ้ำ");
    if (
      p.runes?.length !== 8 ||
      new Set(p.runes.map((r) => r.slot)).size !== 8 ||
      new Set(p.runes.map((r) => r.uid)).size !== 8 ||
      p.runes.some((r) => !owned.has(r.uid))
    )
      throw Error("Divinity ที่สวมอยู่ไม่ตรงกับคลังหรือมีช่องซ้ำ");
    if (
      p.gear?.some((g) => !uid(g.uid)) ||
      new Set(p.gear.map((g) => g.slot)).size !== p.gear.length
    )
      throw Error("ช่องอุปกรณ์หรือ UID ไม่ถูกต้อง");
    const awakening = p.enchantAwakeningReview;
    if (awakening) {
      const slots = new Set([0, 1, 2, 3, 4, 5, 6, 13]);
      if (
        awakening.characterUid !== p.characterUid ||
        awakening.planName !== p.name ||
        awakening.planIndex !== p.planIndex ||
        awakening.size !== p.size ||
        awakening.source.timestampUtc !== p.timestampUtc ||
        !input.sources.some(
          (s) =>
            s.file === awakening.source.file &&
            s.sha256 === awakening.source.sha256,
        ) ||
        awakening.serverActiveTier !== null ||
        awakening.activeEquipExtra !== null ||
        awakening.appliedToCalculator !== false ||
        awakening.slotTotals.length !== 8 ||
        new Set(awakening.slotTotals.map((s) => s.slot)).size !== 8 ||
        awakening.slotTotals.some((s) => {
          const gear = p.gear.find((g) => g.slot === s.storedPlanSlot);
          return (
            !slots.has(s.slot) ||
            !gear ||
            gear.uid !== s.gearUid ||
            gear.enchant?.uid !== s.enchantCardUid ||
            s.activeLevels.length !== 3 ||
            !s.activeLevels.every((n) => Number.isSafeInteger(n) && n >= 0) ||
            s.levelSum !== s.activeLevels.reduce((a, b) => a + b, 0) ||
            JSON.stringify(s.activeLevels) !==
              JSON.stringify(gear.enchant.enchantmentLevel)
          );
        })
      )
        throw Error("หลักฐานปลุกพลัง Enchant ไม่ตรงกับฐานหรือค่าที่สวม");
    }
  }
  return input;
}
