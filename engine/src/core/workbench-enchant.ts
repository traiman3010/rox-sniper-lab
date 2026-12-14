import type { CharacterPreset, CharacterReview } from "./character-profile";
import type { Localized } from "./types";
import { referenceEnchantTotals } from "./workbench-stat-reference";
export interface EnchantEntry {
  id: number;
  libraryId: number;
  libraryName: string;
  city: Localized | null;
  attrId: number;
  name: Localized;
  percentage: boolean;
  inverse: boolean;
  equipmentTypes: number[];
  levels: Record<
    string,
    { level: number; rawValue: number; displayValue: number }
  >;
}
export interface EnchantCatalog {
  format: string;
  baseline: string;
  entries: EnchantEntry[];
  sources: { path: string; sha256: string }[];
}
export interface EnchantPick {
  slot: number;
  lines: { id: number; level: number }[];
}
export interface EnchantOptions {
  baseTier: number;
  autoTier: boolean;
  trialTier: number;
  weaponWeight: number;
  otherWeight: number;
}
export const defaultEnchantOptions = (p: CharacterPreset): EnchantOptions => ({
  baseTier: p.enchantAwakeningReview?.highestEligibleTier?.tier ?? 8,
  autoTier: true,
  trialTier: 8,
  weaponWeight: 1,
  otherWeight: 1,
});
export function originalEnchants(p: CharacterPreset): EnchantPick[] {
  return p.gear
    .filter((g) => g.enchant)
    .map((g) => ({
      slot: g.slot,
      lines: g.enchant!.enchantmentId.map((id, i) => ({
        id,
        level: g.enchant!.enchantmentLevel[i],
      })),
    }));
}
export function enchantTier(picks: EnchantPick[]) {
  const sums = picks.flatMap((p) =>
    p.slot === 0 ? [sum(p), sum(p)] : [sum(p)],
  );
  let tier = 0;
  for (let i = 1; i <= 10; i++) {
    const threshold = 15 + 3 * i;
    const required = i === 1 ? 2 : i === 2 ? 4 : i === 3 ? 6 : 8;
    if (sums.filter((s) => s >= threshold).length >= required) tier = i;
  }
  return tier;
}
const sum = (p: EnchantPick) => p.lines.reduce((s, l) => s + l.level, 0);
export function projectEnchants(
  profile: CharacterReview,
  preset: CharacterPreset,
  catalog: EnchantCatalog,
  picks: EnchantPick[],
  options: EnchantOptions,
) {
  const original = originalEnchants(preset);
  if (
    picks.length !== original.length ||
    new Set(picks.map((p) => p.slot)).size !== picks.length
  )
    throw Error("Enchant ต้องครบช่องและไม่ซ้ำ");
  for (const n of [options.baseTier, options.trialTier])
    if (!Number.isInteger(n) || n < 0 || n > 10)
      throw Error("ขั้นปลุกพลังไม่ถูกต้อง");
  for (const n of [options.weaponWeight, options.otherWeight])
    if (!Number.isFinite(n) || n <= 0 || n > 10)
      throw Error("ตัวคูณ Enchant ไม่ถูกต้อง");
  const eligible = enchantTier(picks),
    trialTier = options.autoTier ? eligible : options.trialTier;
  if (trialTier > eligible)
    throw Error("ขั้นปลุกพลังที่เลือกสูงกว่าเกณฑ์ชุดทดลอง");
  const totals = (rows: EnchantPick[], tier: number) => {
    const out: Record<number, number> = {};
    for (const pick of rows) {
      const gear = preset.gear.find((g) => g.slot === pick.slot);
      const card = profile.enchantLibrary?.records.find(
        (c) => c.uid === gear?.enchant?.uid,
      );
      if (!gear?.enchant || !card || pick.lines.length !== 3)
        throw Error("Enchant ไม่ตรงช่องอุปกรณ์");
      for (const line of pick.lines) {
        if (line.id === 0 && line.level === 0) continue;
        const entry = catalog.entries.find((e) => e.id === line.id);
        const lv = entry?.levels[String(line.level)];
        if (!entry || !lv || !entry.equipmentTypes.includes(card.equipmentType))
          throw Error("Enchant ชนิดหรือเลเวลใช้กับช่องนี้ไม่ได้");
        const value =
          lv.rawValue *
          (entry.inverse ? -1 : 1) *
          (pick.slot === 0 ? options.weaponWeight : options.otherWeight);
        out[entry.attrId] = (out[entry.attrId] ?? 0) + value;
      }
    }
    return { raw: out, effective: referenceEnchantTotals(out, tier) };
  };
  const baseline = totals(original, options.baseTier),
    candidate = totals(picks, trialTier),
    before = baseline.effective,
    after = candidate.effective,
    rawDelta: Record<number, number> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const n = (after[+k] ?? 0) - (before[+k] ?? 0);
    if (Math.abs(n) > 1e-8) rawDelta[+k] = n;
  }
  const changed =
    JSON.stringify(original) !== JSON.stringify(picks) ||
    trialTier !== options.baseTier;
  return {
    rawDelta,
    eligibleTier: eligible,
    trialTier,
    baseTier: options.baseTier,
    before,
    after,
    beforeRaw: baseline.raw,
    afterRaw: candidate.raw,
    changed,
    notes: changed
      ? [
          "Enchant ตามชีต: รวมค่าทุกช่องแยกตามสแตท × (1 + โบนัสปลุกพลัง); INT/DEX/P.ATK ปัดลงทั้งกลุ่มก่อนใช้ Increase ไม่ปัดแยกบรรทัด",
          ...(options.weaponWeight !== 1 || options.otherWeight !== 1
            ? ["Enchant: ใช้น้ำหนักช่องที่กำหนดเองเพิ่มเติมจากสูตรชีต"]
            : []),
          ...(trialTier !== options.baseTier
            ? [
                `ปลุกพลัง Enchant ${options.baseTier} → ${trialTier}: คำนวณผลต่างทุกช่องแล้ว`,
              ]
            : []),
        ]
      : [],
  };
}
