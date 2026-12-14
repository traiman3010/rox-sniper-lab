import type { CapturedRune } from "./character-profile";

export type RuneProbeKind = "flatDex" | "flatAtk" | "dexPercent" | "atkPercent";
export interface RuneProbePair {
  kind: RuneProbeKind;
  from: CapturedRune;
  to: CapturedRune;
  changes: { attrId: number; rawDelta: number }[];
  relevantDelta: number;
}
// Hold every primary stat and primary-stat increase constant, except the
// tested field. Other changes are retained for review, not silently ignored.
const attackFields = new Set([1, 2, 3, 4, 5, 6, 10, 49, 305, 306, 307, 308, 309, 310]);
const testedFields: Record<RuneProbeKind, number> = { flatDex: 5, flatAtk: 10, dexPercent: 309, atkPercent: 49 };
const equal = (a: number, b: number) => Math.abs(a - b) < 1e-8;
function totals(rune: CapturedRune) {
  if (!rune.attributes?.length) throw Error("ยังไม่มีค่าของ Divinity ที่ผูกกับตาราง");
  const result = new Map<number, number>();
  for (const a of rune.attributes) {
    const raw = a.rawValue ?? a.displayValue / (a.isPercentage ? 100 : 1);
    if (!Number.isFinite(raw)) throw Error("ค่าสแตท Divinity ไม่ถูกต้อง");
    result.set(a.attrId, (result.get(a.attrId) ?? 0) + raw);
  }
  return result;
}

/** Candidate experiments, never an optimized build or verified coefficients. */
export function findOwnedRuneProbePairs(runes: CapturedRune[]): RuneProbePair[] {
  if (runes.length > 4096 || new Set(runes.map((r) => r.uid)).size !== runes.length)
    throw Error("คลัง Divinity เกินขอบเขตหรือมี UID ซ้ำ");
  const groups = new Map<string, CapturedRune[]>();
  for (const rune of runes) {
    if (!rune.attributes?.length) continue;
    const key = JSON.stringify([rune.static_id, rune.level, rune.light, [...rune.labels].sort((a, b) => a - b)]);
    const group = groups.get(key) ?? []; group.push(rune); groups.set(key, group);
  }
  const candidates: RuneProbePair[] = [];
  for (const group of groups.values()) {
    const sums = group.map(totals);
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const changes = [...new Set([...sums[i].keys(), ...sums[j].keys()])]
        .map((attrId) => ({ attrId, rawDelta: (sums[j].get(attrId) ?? 0) - (sums[i].get(attrId) ?? 0) }))
        .filter((d) => !equal(d.rawDelta, 0)).sort((a, b) => a.attrId - b.attrId);
      const relevant = changes.filter((d) => attackFields.has(d.attrId));
      if (relevant.length !== 1) continue;
      const kind = (Object.keys(testedFields) as RuneProbeKind[]).find((k) => testedFields[k] === relevant[0].attrId);
      if (kind) candidates.push({ kind, from: group[i], to: group[j], changes, relevantDelta: relevant[0].rawDelta });
    }
  }
  return candidates;
}

/** A→B→A catches drift. The ATK result is a measured DEX sensitivity;
 * it does not assume that one DEX intrinsically grants ten base P.ATK. */
export function evaluateFlatDexProbe(input: {
  rawDexDelta: number;
  a: { dex: number; patk: number };
  b: { dex: number; patk: number };
  repeatA: { dex: number; patk: number };
  conditionsConfirmed: boolean;
}) {
  const { rawDexDelta, a, b, repeatA } = input;
  if (!input.conditionsConfirmed) throw Error("ต้องยืนยันเงื่อนไขสกิล บัฟ และอุปกรณ์ให้คงที่ก่อน");
  if (![rawDexDelta, a.dex, a.patk, b.dex, b.patk, repeatA.dex, repeatA.patk].every(Number.isFinite) ||
      [a.dex, a.patk, b.dex, b.patk, repeatA.dex, repeatA.patk].some((n) => n <= 0) || equal(rawDexDelta, 0))
    throw Error("กรอกสแตทครบและต้องมี DEX ดิบเปลี่ยนจริง");
  if (!equal(a.dex, repeatA.dex) || !equal(a.patk, repeatA.patk))
    throw Error("กลับชิ้น A แล้วสแตทไม่เท่าเดิม ต้องตรวจบัฟหรือเงื่อนไขที่เปลี่ยน");
  const dexDelta = b.dex - a.dex, patkDelta = b.patk - a.patk;
  const dexMultiplier = dexDelta / rawDexDelta;
  if (dexMultiplier <= 0 || !Number.isFinite(dexMultiplier)) throw Error("ผล DEX ไม่สอดคล้องกับการเปลี่ยนชิ้นที่ระบุ");
  const atkPerFinalDex = patkDelta / dexDelta;
  if (atkPerFinalDex < 0 || !Number.isFinite(atkPerFinalDex)) throw Error("P.ATK เปลี่ยนสวนทางกับ DEX ต้องตรวจตัวแปรอื่น");
  return { dexDelta, patkDelta, dexMultiplier, effectiveDexIncreasePercent: (dexMultiplier - 1) * 100,
    atkPerFinalDex, atkMultiplier: null, canonicalIncreaseAtk: null,
    // Conditional rounding interval: at most one point in the difference
    // only if the two panel readings use ordinary integer rounding.
    dexMultiplierIntegerRoundingRange: [Math.max(0, dexMultiplier - 1 / Math.abs(rawDexDelta)), dexMultiplier + 1 / Math.abs(rawDexDelta)] };
}
