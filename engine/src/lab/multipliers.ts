// Increase DEX / P.ATK multipliers for presets that have no probe calibration.
// Anchor: the probe-calibrated Large snapshot (M_ATK 7.636, M_DEX 2.690). Any
// other preset (Med, Small, or a re-synced Large) uses
//   M_preset = M_anchor + (Σ item Increase%_preset − Σ item Increase%_anchor)
// over the item sources this model can read: Divinity, card static stats and
// Enchant (after awakening). Non-item sources (buffs, passives, Spirit,
// favourability) are assumed unchanged — the cross-check below reports how
// well the derived model reproduces the preset's real final DEX / P.ATK.
import type { CharacterPreset, CharacterReview } from "../core/character-profile";
import { profileStat } from "../core/character-profile";
import { predictAttackStatSwap } from "../core/owned-rune-stat-model";
import {
  defaultEnchantOptions,
  originalEnchants,
  projectEnchants,
} from "../core/workbench-enchant";
import { cardStatic, gearCards } from "./cards";
import type { LabData } from "./engine";

export const SUM_IDS = [4, 5, 10, 49, 308, 309] as const;
export type ItemSums = Record<(typeof SUM_IDS)[number], number>;

export interface MultiplierAnchor {
  format: "rox-sniper-lab-multiplier-anchor-v1";
  presetName: string;
  size: string;
  timestampUtc: string;
  sourceSha256: string;
  dex: number;
  patk: number;
  int: number;
  model: { atkBucket: number; dexBucket: number; dexAtkCoefficient: number };
  sums: ItemSums;
}

export function itemSums(
  data: Pick<LabData, "profile" | "enchants" | "cards">,
  preset: CharacterPreset,
): ItemSums {
  const out = Object.fromEntries(SUM_IDS.map((i) => [i, 0])) as ItemSums;
  const add = (id: number, v: number) => {
    if (id in out) out[id as keyof ItemSums] += v;
  };
  for (const r of preset.runes)
    for (const a of r.attributes ?? []) add(a.attrId, a.rawValue ?? NaN);
  for (const g of preset.gear)
    for (const c of gearCards(g))
      for (const [k, v] of Object.entries(cardStatic(data.cards.get(c.id), c.id).attrs))
        add(+k, v);
  const e = projectEnchants(
    data.profile,
    preset,
    data.enchants,
    originalEnchants(preset),
    defaultEnchantOptions(preset),
  );
  for (const [k, v] of Object.entries(e.before)) add(+k, v);
  return out;
}

export function makeAnchor(
  data: Pick<LabData, "profile" | "enchants" | "cards">,
  preset: CharacterPreset,
): MultiplierAnchor {
  const m = preset.percentCalibration?.conditionalStatModel;
  if (!m) throw Error("พรีเซตนี้ไม่มีตัวคูณสอบเทียบ");
  return {
    format: "rox-sniper-lab-multiplier-anchor-v1",
    presetName: preset.name,
    size: preset.size,
    timestampUtc: preset.timestampUtc,
    sourceSha256: preset.percentCalibration!.referenceSource.sha256,
    dex: profileStat(preset, 5)!,
    patk: profileStat(preset, 10)!,
    int: profileStat(preset, 4)!,
    model: { atkBucket: m.atkBucket, dexBucket: m.dexBucket, dexAtkCoefficient: m.dexAtkCoefficient },
    sums: itemSums(data, preset),
  };
}

export interface PresetMeasurement {
  size: string;
  presetName: string;
  baselineTimestampUtc: string;
  method: string;
  dexBucket: number;
  dexBucketRange: [number, number];
  atkBucket: number;
  dexAtkCoefficient: number;
  measuredUtc: string;
}

export interface DerivedModel {
  /** Preset whose (calibrated or measured) model the derivation started from. */
  anchorName?: string;
  /** Set when the multipliers come from an in-game probe of this exact baseline. */
  measured?: PresetMeasurement;
  atkBucket: number;
  dexBucket: number;
  dexAtkCoefficient: number;
  delta: ItemSums;
  check: { dexPredicted: number; dexActual: number; patkPredicted: number; patkActual: number };
}

export function deriveModel(
  data: Pick<LabData, "profile" | "enchants" | "cards">,
  preset: CharacterPreset,
  anchor: MultiplierAnchor,
): DerivedModel {
  const sums = itemSums(data, preset);
  const delta = Object.fromEntries(
    SUM_IDS.map((i) => [i, sums[i] - anchor.sums[i]]),
  ) as ItemSums;
  const predicted = predictAttackStatSwap({
    dex: anchor.dex,
    patk: anchor.patk,
    dexBucket: anchor.model.dexBucket,
    atkBucket: anchor.model.atkBucket,
    dexAtkCoefficient: anchor.model.dexAtkCoefficient,
    flatDexDelta: delta[5],
    dexPercentDelta: delta[309],
    flatAtkDelta: delta[10],
    atkPercentDelta: delta[49],
  });
  return {
    atkBucket: anchor.model.atkBucket + delta[49],
    dexBucket: anchor.model.dexBucket + delta[309],
    dexAtkCoefficient: anchor.model.dexAtkCoefficient,
    delta,
    check: {
      dexPredicted: predicted.dex,
      dexActual: profileStat(preset, 5)!,
      patkPredicted: predicted.patk,
      patkActual: profileStat(preset, 10)!,
    },
  };
}

/** Profile copy where every preset without its own calibration carries a
 * measured model (in-game probe bound to that exact baseline) or a derived,
 * clearly labelled one. Derivation uses the calibrated/measured preset whose
 * capture time is closest, so captures from the same game state anchor each other. */
export function withDerivedModels(
  data: Pick<LabData, "profile" | "enchants" | "cards">,
  anchor: MultiplierAnchor | null,
  measurements: PresetMeasurement[] = [],
): { profile: CharacterReview; derived: Record<string, DerivedModel> } {
  const derived: Record<string, DerivedModel> = {};
  if (!anchor) return { profile: data.profile, derived };
  const profile = structuredClone(data.profile);
  const ctx = { ...data, profile };
  const measuredOf = (p: CharacterPreset) =>
    measurements.find((x) => x.size === p.size && x.baselineTimestampUtc === p.timestampUtc);
  const anchors: MultiplierAnchor[] = [anchor];
  for (const p of profile.presets) {
    const m = measuredOf(p);
    if (m && !p.percentCalibration?.conditionalStatModel)
      anchors.push({
        format: "rox-sniper-lab-multiplier-anchor-v1",
        presetName: p.name,
        size: p.size,
        timestampUtc: p.timestampUtc,
        sourceSha256: p.enchantAwakeningReview?.source.sha256 ?? "",
        dex: profileStat(p, 5)!,
        patk: profileStat(p, 10)!,
        int: profileStat(p, 4)!,
        model: { atkBucket: m.atkBucket, dexBucket: m.dexBucket, dexAtkCoefficient: m.dexAtkCoefficient },
        sums: itemSums(ctx, p),
      });
  }
  for (const p of profile.presets) {
    if (p.percentCalibration?.conditionalStatModel || !p.enchantAwakeningReview) continue;
    const m = measuredOf(p);
    const t = Date.parse(p.timestampUtc);
    const base = anchors
      .filter((a) => !(a.size === p.size && a.timestampUtc === p.timestampUtc))
      .sort((a, b) => Math.abs(Date.parse(a.timestampUtc) - t) - Math.abs(Date.parse(b.timestampUtc) - t))[0];
    const derivedModel = { ...deriveModel(ctx, p, base), anchorName: `${base.presetName} (${base.timestampUtc.slice(0, 10)})` };
    const d: DerivedModel = m
      ? { ...derivedModel, measured: m, atkBucket: m.atkBucket, dexBucket: m.dexBucket, dexAtkCoefficient: m.dexAtkCoefficient }
      : derivedModel;
    derived[p.size] = d;
    const src = p.enchantAwakeningReview.source;
    p.percentCalibration = {
      conditionalStatModel: {
        atkBucket: d.atkBucket,
        dexBucket: d.dexBucket,
        dexAtkCoefficient: d.dexAtkCoefficient,
        basis: m
          ? `measured: ${m.method}`
          : `derived: ${derivedModel.anchorName} model + item Increase% differences (Divinity, card static, Enchant)`,
        scope: `${p.name}; non-item sources assumed equal to the anchor snapshot`,
        canonicalPropertiesRecovered: false,
      },
      referenceSource: { file: src.file, sha256: src.sha256, timestampUtc: p.timestampUtc },
      limitations: [
        m
          ? "ตัวคูณวัดจากเกมด้วยการสลับ Divinity หนึ่งชิ้น (ปัดเศษตามพาเนล)"
          : `ตัวคูณอนุมานจาก ${derivedModel.anchorName} + ผลต่าง Increase% ของไอเท็มที่อ่านได้`,
      ],
      appliedToCalculator: false,
      originalGearRestoration: {
        fullRawStateMatches: false,
        attackAndBuildStateMatches: false,
        observedRegenerationDrift: [],
      },
      measurements: [],
    };
  }
  return { profile, derived };
}
