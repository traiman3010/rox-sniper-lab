import type { CharacterPreset } from "./character-profile";
import { profileStat } from "./character-profile";
import type { Build } from "./types";
import { predictAttackStatSwap } from "./owned-rune-stat-model";

/** Hypothetical stat differences, not a claim that an owned item produces them. */
export interface CharacterStatChanges {
  flatDex: number;
  dexPercentPoints: number;
  flatAtk: number;
  atkPercentPoints: number;
  critDamagePoints: number;
  finalPhysicalBonusPoints: number;
  neutralEnhancePoints: number;
  sizeBonusPoints: number;
}
export const emptyCharacterStatChanges = (): CharacterStatChanges => ({
  flatDex: 0,
  dexPercentPoints: 0,
  flatAtk: 0,
  atkPercentPoints: 0,
  critDamagePoints: 0,
  finalPhysicalBonusPoints: 0,
  neutralEnhancePoints: 0,
  sizeBonusPoints: 0,
});

export function projectCharacterStatChanges(
  preset: CharacterPreset,
  anchor: Build,
  changes: CharacterStatChanges,
) {
  if (!Object.values(changes).every(Number.isFinite))
    throw Error("ผลต่างสแตทต้องเป็นตัวเลขจำกัด");
  if (
    anchor.stats.patk !== profileStat(preset, 10) ||
    anchor.stats.dex !== profileStat(preset, 5)
  )
    throw Error("สแตทตั้งต้นไม่ตรงกับฐานตัวละครที่เลือก");
  const build = structuredClone(anchor),
    notes: string[] = [];
  const attackChanged =
    changes.flatDex !== 0 ||
    changes.dexPercentPoints !== 0 ||
    changes.flatAtk !== 0 ||
    changes.atkPercentPoints !== 0;
  if (attackChanged) {
    const evidence = preset.percentCalibration,
      source = preset.enchantAwakeningReview?.source;
    if (
      !evidence ||
      !source ||
      preset.size !== "Large" ||
      evidence.referenceSource.sha256 !== source.sha256 ||
      evidence.referenceSource.timestampUtc !== preset.timestampUtc ||
      evidence.conditionalStatModel.atkBucket !== anchor.stats.atkMultiplier
    )
      throw Error("การเปลี่ยน DEX/P.ATK ต้องใช้ตัวคูณที่ผูกกับฐานนี้โดยตรง");
    const model = evidence.conditionalStatModel;
    const projection = predictAttackStatSwap({
      dex: anchor.stats.dex,
      patk: anchor.stats.patk,
      dexBucket: model.dexBucket,
      atkBucket: model.atkBucket,
      dexAtkCoefficient: model.dexAtkCoefficient,
      flatDexDelta: changes.flatDex,
      dexPercentDelta: changes.dexPercentPoints / 100,
      flatAtkDelta: changes.flatAtk,
      atkPercentDelta: changes.atkPercentPoints / 100,
    });
    build.stats.dex = projection.dex;
    build.stats.patk = projection.patk;
    build.stats.increaseDex = (projection.dexBucket - 1) * 100;
    build.stats.atkMultiplier = projection.atkBucket;
    notes.push(
      "ผลต่าง DEX/P.ATK ใช้โมเดลสอบเทียบเฉพาะ Large; การรวมก้อนและการปัดเศษยังเป็นข้อจำกัด",
    );
  }
  build.stats.critDamage += changes.critDamagePoints;
  build.stats.finalPhysicalBonus += changes.finalPhysicalBonusPoints;
  build.stats.neutralEnhance += changes.neutralEnhancePoints;
  if (build.attackElement === "Neutral")
    build.stats.elementEnhance += changes.neutralEnhancePoints;
  build.stats.sizeEnhance += changes.sizeBonusPoints;
  if (
    ![
      build.stats.critDamage,
      build.stats.finalPhysicalBonus,
      build.stats.neutralEnhance,
      build.stats.elementEnhance,
      build.stats.sizeEnhance,
    ].every((n) => Number.isFinite(n) && n >= 0)
  )
    throw Error("ผลต่างทำให้สแตทหลังเปลี่ยนอยู่นอกขอบเขต");
  return {
    build,
    notes,
    scope: "hypothetical-stat-delta-from-actual-panel" as const,
  };
}
