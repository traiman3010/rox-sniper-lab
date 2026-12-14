// Equipment -> panel only. Damage is exclusively Claude's engine-api.ts.
// User-authorized approximation layer, 22 Oct 2026. Never writes the real build.
// The captured panel is the anchor; zero delta is identity, NOT an independent
// proof that all item effects were reconstructed. See INTEGRATION.md.
import type { BuildInput, Catalog, GearPick, ResolvedStats } from './types';
import { divinityTotals, sameDivinity } from './divinity';
import { setStaticStats } from './card-sets';

type Totals = Record<number, number>;
const add = (out: Totals, id: number, value: number) => {
  if (!Number.isFinite(value)) throw Error(`สเตท ${id} ไม่ใช่ตัวเลข`);
  out[id] = (out[id] ?? 0) + value;
};
const ENCHANT_SLOTS = new Set(['weapon', 'offhand', 'armor', 'cloak', 'shoes', 'acc1', 'acc2', 'talisman']);
const integer = (n: number, label: string) => {
  if (!Number.isInteger(n) || n < 0) throw Error(`${label} ไม่ถูกต้อง`);
};
export function enchantTier(gear: GearPick[], catalog: Catalog) {
  const totals = gear.filter(g => ENCHANT_SLOTS.has(g.slot)).flatMap(g => {
    const item = catalog.items.find(i => i.id === g.itemId);
    const sum = g.enchants.reduce((n, e) => n + e.level, 0);
    return g.slot === 'weapon' && item?.two ? [sum, sum] : [sum];
  });
  let tier = 0;
  for (let i = 1; i <= 10; i++)
    if (totals.filter(n => n >= 15 + 3 * i).length >= (i === 1 ? 2 : i === 2 ? 4 : i === 3 ? 6 : 8)) tier = i;
  return tier;
}

// Upgrade / Refine Awakening (client data_adventure_resonate + EquipResonateSinglePropTipCp):
// 8 counted positions (a two-handed weapon fills both hands), Upgrade thresholds per class
// weapon / armor (armor, cloak, shoes) / accessory (acc1, acc2, talisman); the highest tier
// passed multiplies every piece's Upgrade/Refine rows. Owner check 14 Dec 2026: Upgrade XI
// +105%, Refine VI +60%; the Cat Bell -> ring swap then lands within 1% of the game.
const AWAKEN_CLASS: Record<string, number> = { weapon: 0, offhand: 0, armor: 1, cloak: 1, shoes: 1, acc1: 2, acc2: 2, talisman: 2 };
export function equipAwakening(gear: GearPick[], catalog: Catalog) {
  const positions = gear.filter(g => g.slot in AWAKEN_CLASS).flatMap(g =>
    g.slot === 'weapon' && catalog.items.find(i => i.id === g.itemId)?.two ? [g, g] : [g]);
  const best = (kind: 'upgrade' | 'refine') => Math.max(0, ...(catalog.awakening?.[kind] ?? [])
    .filter(t => positions.filter(g => (kind === 'upgrade' ? g.upgrade : g.refine) >= t.tp[kind === 'upgrade' ? AWAKEN_CLASS[g.slot] : 0]).length >= t.times)
    .map(t => t.extra));
  return { upgrade: best('upgrade'), refine: best('refine') };
}

function gearTotals(gear: GearPick[], catalog: Catalog): Totals {
  const out: Totals = {}, enchants: Totals = {}, refines: Totals = {}, upgrades: Totals = {};
  const tier = enchantTier(gear, catalog), awaken = equipAwakening(gear, catalog);
  const slots = new Set<string>();
  for (const g of gear) {
    if (slots.has(g.slot)) throw Error(`ช่องอุปกรณ์ซ้ำ: ${g.slot}`);
    slots.add(g.slot);
    const item = catalog.items.find(i => i.id === g.itemId);
    if (!item) throw Error(`ไม่พบไอเท็ม ${g.itemId}`);
    integer(g.refine, 'รีไฟน์'); integer(g.upgrade, 'อัปเกรด');
    integer(g.extraHoles, 'รูเพิ่ม');
    item.base.forEach(p => add(out, p.id, p.value));
    for (const [id, value] of readTable(catalog.refineTables, item.refineId, g.refine, item.name, 'รีไฟน์')) add(refines, id, value);
    for (const [id, value] of readTable(catalog.upgradeTables, item.upgradeId, g.upgrade, item.name, 'อัปเกรด')) add(upgrades, id, value);
    if (g.cards.length > item.maxHoles + g.extraHoles) throw Error(`${item.name}: การ์ดเกินจำนวนรู`);
    for (const pick of g.cards) {
      if (!pick.id) continue;
      const card = catalog.cards.find(c => c.id === pick.id);
      if (!card || !card.slots.some(s => item.cardSlots.includes(s))) throw Error(`${item.name}: การ์ดไม่ตรงช่อง`);
      integer(pick.star, 'ดาวการ์ด');
      // Effect-only cards have no static rows; do not invent stat values.
      const level = card.levels[pick.star] ?? (!card.levels.length && pick.star === 0 ? [] : undefined);
      if (!level) throw Error(`${card.name}: ไม่มีข้อมูลดาว ${pick.star}`);
      level.forEach(p => add(out, p.id, p.value));
    }
    const rows = new Set<number>();
    for (const e of g.enchants) {
      if (rows.has(e.row)) throw Error(`${item.name}: Enchant แถวซ้ำ`);
      rows.add(e.row);
      if (!e.level && !e.propertyId) continue;
      integer(e.level, 'เลเวล Enchant');
      const library = catalog.libraries.find(l => l.id === e.libraryId);
      const entry = library?.slots[e.row]?.attrs.find(a => a.propertyId === e.propertyId);
      const value = entry?.values[e.level - 1];
      if (library?.group !== item.enchantGroup || value === undefined) throw Error(`${item.name}: Enchant ไม่ตรงตาราง/แถว/เลเวล`);
      add(enchants, e.propertyId, value);
    }
  }
  for (const [rows, extra] of [[enchants, tier * 10], [refines, awaken.refine], [upgrades, awaken.upgrade]] as const)
    for (const [key, value] of Object.entries(rows)) {
      const n = value * (1 + extra / 100);
      add(out, +key, [4, 5, 10].includes(+key) ? Math.trunc(n + 1e-9) : n);
    }
  // Permanent stats of complete card sets (card-sets.ts), so breaking or completing one moves the delta.
  for (const [id, value] of setStaticStats({ gear } as BuildInput, catalog)) add(out, id, value);
  return out;
}

function readTable(tables: object, id: number | null, level: number, name: string, kind: string): number[][] {
  if (id == null) {
    if (level) throw Error(`${name}: ไม่มีตาราง${kind}`);
    return [];
  }
  const table = (tables as Record<string, Record<number, number[][]>>)[id];
  const row = table?.[level];
  if (!row) {
    if (level === 0) return [];
    throw Error(`${name}: ไม่มีข้อมูล${kind} ${level}`);
  }
  return row;
}

export function canonicalPanel(input: Record<string, number>, catalog: Catalog) {
  const panel = { ...input };
  for (let id = 100; id <= 119; id++) {
    const name = catalog.properties[id]?.name;
    if (!name) continue;
    const suffix = name.replace('Bonus DMG to ', '');
    const key = `${id < 110 ? 'Race' : 'Element'}: ${suffix}`;
    const capture = id < 110 ? name : `${name} Attribute Monsters`;
    panel[key] = input[key] ?? input[capture] ?? 0;
  }
  panel['Neutral Enhance'] = input['Neutral Enhance'] ?? input['Neutral Enhancement'] ?? 0;
  return panel;
}

/** Item Increase DEX% / P.ATK% totals in % (gear incl. Awakening, cards, Enchant + Divinity). */
export function percentSums(build: BuildInput, catalog: Catalog) {
  const t = gearTotals(build.gear, catalog);
  if (catalog.divinity && build.divinity)
    for (const [id, v] of Object.entries(divinityTotals(catalog.divinity, build.divinity))) add(t, +id, v);
  return { dex: t[309] ?? 0, atk: t[49] ?? 0 };
}

/** Owner, 14 Dec 2026: multipliers for the current baseline. Its own in-game measurement when
 * there is one; otherwise the newest measurement of the same size plus the difference in item
 * Increase DEX% / P.ATK% (non-item sources assumed unchanged); otherwise the catalog's anchor. */
export function activeProjection(catalog: Catalog): Catalog['projection'] {
  const p = catalog.projection, b = catalog.baseline, rows = catalog.measurements ?? [];
  if (!p || !rows.length) return p;
  const size = p.size ?? rows.find(r => r.presetName === b.name)?.size;
  const exact = rows.find(r => r.baselineTimestampUtc === b.captured && (!size || r.size === size));
  if (exact) return { ...p, atkBucket: exact.atkBucket, dexBucket: exact.dexBucket, dexAtkCoefficient: exact.dexAtkCoefficient,
    source: `ค่าวัดในเกมของฐานนี้ (${exact.baselineTimestampUtc.slice(0, 10)})` };
  const row = rows.filter(r => r.size === size && r.itemPercent)
    .sort((x, y) => Date.parse(y.baselineTimestampUtc) - Date.parse(x.baselineTimestampUtc))[0];
  if (!row || !b.build) return p;
  const now = percentSums(b.build, catalog);
  return {
    ...p,
    dexBucket: row.dexBucket + (now.dex - row.itemPercent!.dex) / 100,
    atkBucket: row.atkBucket + (now.atk - row.itemPercent!.atk) / 100,
    dexAtkCoefficient: row.dexAtkCoefficient,
    source: `ค่าวัดในเกม ${row.baselineTimestampUtc.slice(0, 10)} + ผลต่าง Increase% ของไอเท็ม · approx`,
  };
}

export function projectEquipmentStats(build: BuildInput, catalog: Catalog): ResolvedStats {
  const anchor = catalog.baseline.build;
  const panel = canonicalPanel(build.baseStats ?? anchor.baseStats ?? {}, catalog);
  const before = gearTotals(anchor.gear, catalog), after = gearTotals(build.gear, catalog);
  // Divinity: plain stats as a delta against the captured pieces, like gear.
  // Its Increase INT already sits in intBucket (captured Divinity rule).
  const divinityChanged = !!build.divinity && !sameDivinity(anchor.divinity, build.divinity);
  const warnings: string[] = [];
  if (divinityChanged) {
    if (!catalog.divinity || !anchor.divinity) warnings.push('Divinity: ไม่มีชุดฐานที่บันทึกไว้ จึงยังไม่คิดส่วนต่าง');
    else for (const [rows, pieces] of [[before, anchor.divinity], [after, build.divinity!]] as const)
      for (const [id, v] of Object.entries(divinityTotals(catalog.divinity, pieces))) add(rows, +id, v);
  }
  const delta: Totals = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const v = (after[+key] ?? 0) - (before[+key] ?? 0);
    if (Math.abs(v) > 1e-8) delta[+key] = v;
  }
  const sources: ResolvedStats['sources'] = [];
  const m = activeProjection(catalog);
  const gearChanged = JSON.stringify(anchor.gear) !== JSON.stringify(build.gear);
  const changed = gearChanged || divinityChanged;
  if (divinityChanged && catalog.divinity && anchor.divinity)
    warnings.push('approx: Divinity คิดสเตทคงที่ + Flash ช่อง 1 และ 8 (เอฟเฟกต์ระหว่างสู้) · ป้าย/เซตป้าย/Flash ช่อง 2–7 ไม่ได้คิด');
  if (gearChanged)
    warnings.push('approx: ผลสลับของใช้ส่วนต่างสเตทคงที่ ยังไม่ครบโบนัสเซต เอฟเฟกต์พิเศษ และปลุกพลังการ์ด');
  if (changed) warnings.push(`ตัวคูณ DEX/P.ATK อ้างอิง:${m?.source ?? 'ไม่มีข้อมูล'}`);
  // Owner, 14 Dec: STR gives Wind Hawk no P.ATK (DEX is the main stat); assume
  // 1 LUK = 1 P.ATK before the P.ATK% multiplier, like DEX's coefficient.
  const atk = delta[10] ?? 0, dex = delta[5] ?? 0, int = delta[4] ?? 0, luk = delta[6] ?? 0;
  const atkPct = (delta[49] ?? 0) / 100, dexPct = (delta[309] ?? 0) / 100, intPct = (delta[308] ?? 0) / 100;
  if (luk) warnings.push('approx: LUK คิด 1 LUK = 1 P.ATK ก่อนคูณ P.ATK% (ค่าประมาณจากเจ้าของ)');
  if (atk || dex || int || luk || atkPct || dexPct || intPct) {
    if (!m) throw Error('ไม่มีตัวคูณแปลงสเตท: หยุดคำนวณ ไม่ใช้ 0 แทน');
    const nextDexBucket = m.dexBucket + dexPct, nextAtkBucket = m.atkBucket + atkPct, nextIntBucket = m.intBucket + intPct;
    if (Math.min(nextDexBucket, nextAtkBucket, nextIntBucket) <= 0) throw Error('ตัวคูณสเตทหลังสลับไม่ถูกต้อง');
    const oldDex = panel.DEX ?? 0;
    const nextDex = (oldDex / m.dexBucket + dex) * nextDexBucket;
    if (dex || dexPct) panel.DEX = Math.trunc(nextDex);
    if (int || intPct) panel.INT = Math.trunc(((panel.INT ?? 0) / m.intBucket + int) * nextIntBucket);
    if (atk || atkPct || dex || dexPct || luk)
      panel['P.ATK'] = Math.trunc(((panel['P.ATK'] ?? 0) / m.atkBucket + atk + luk + (nextDex - oldDex) * m.dexAtkCoefficient) * nextAtkBucket);
    for (const key of ['DEX', 'INT', 'P.ATK']) {
      const diff = (panel[key] ?? 0) - (build.baseStats?.[key] ?? anchor.baseStats?.[key] ?? 0);
      if (diff) sources.push({ stat: key, from: 'อุปกรณ์/Divinity · approx', value: diff });
    }
  }
  let pdmgRate = 0;
  for (const [key, value] of Object.entries(delta)) {
    const id = +key;
    if ([4, 5, 10, 49, 308, 309].includes(id)) continue;
    if (id === 377) { pdmgRate += value; continue; }
    const prop = catalog.properties[key];
    if (!prop) { warnings.push(`สเตท ${id}: ยังไม่รองรับ`); continue; }
    let name = prop.name;
    if (id >= 100 && id <= 119) name = `${id < 110 ? 'Race' : 'Element'}: ${name.replace('Bonus DMG to ', '')}`;
    if (id === 146) name = 'Neutral Enhance';
    if (id === 15) name = 'Final ASPD';
    if (id === 6) name = 'Luck'; // synced panel key (catalog says 'LUK')
    if (prop.percentage && ['DEX', 'INT', 'P.ATK'].includes(name)) { warnings.push(`${name}%: ยังไม่รองรับ`); continue; }
    panel[name] = (panel[name] ?? 0) + value;
    sources.push({ stat: name, from: 'อุปกรณ์/Divinity · approx', value });
  }
  // Owner, 22 Oct: a P.DMG Bonus Rate change multiplies the panel's flat P.DMG
  // Bonus directly (approx; the hidden rate bucket is unknown). Flat P.DMG is
  // tiny next to CritDMG x P.ATK on Large, so this barely moves damage.
  if (pdmgRate) {
    const before = panel['P.DMG Bonus'] ?? 0;
    panel['P.DMG Bonus'] = before * (1 + pdmgRate / 100);
    panel['P.DMG Bonus Percentage'] = (panel['P.DMG Bonus Percentage'] ?? 0) + pdmgRate; // display only
    sources.push({ stat: 'P.DMG Bonus', from: `อัตรา P.DMG Bonus ${pdmgRate > 0 ? '+' : ''}${pdmgRate}% · approx`, value: panel['P.DMG Bonus'] - before });
    warnings.push('approx: อัตรา P.DMG Bonus คูณ P.DMG Bonus ดิบบนพาเนลโดยตรง');
  }
  const baseTier = enchantTier(anchor.gear, catalog), trialTier = enchantTier(build.gear, catalog);
  if (baseTier !== trialTier) warnings.push(`approx: ปลุกพลัง Enchant ${baseTier} → ${trialTier} · คำนวณใหม่ทั้งชุด`);
  const baseAwaken = equipAwakening(anchor.gear, catalog), trialAwaken = equipAwakening(build.gear, catalog);
  for (const [kind, label] of [['upgrade', 'Upgrade'], ['refine', 'Refine']] as const)
    if (baseAwaken[kind] !== trialAwaken[kind])
      warnings.push(`approx: ปลุกพลัง ${label} +${baseAwaken[kind]}% → +${trialAwaken[kind]}% · คำนวณใหม่ทุกชิ้น`);
  if (gearChanged) for (const slot of new Set([...anchor.gear, ...build.gear].map(g => g.slot))) {
    const a = anchor.gear.find(g => g.slot === slot), b = build.gear.find(g => g.slot === slot);
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const item = catalog.items.find(i => i.id === b?.itemId);
    if (item?.effects.length || item?.setIds.length) warnings.push(`${item.name}: เอฟเฟกต์พิเศษ/เซตยังไม่ได้แปลง`);
    if (JSON.stringify(a?.cards) !== JSON.stringify(b?.cards)) warnings.push(`${slot}: รวมเฉพาะสเตทคงที่ของการ์ด; proc/เซต/เพิ่มเลเวลสกิลยังไม่รวม`);
  }
  // Hidden Increase P.ATK bucket of the projected panel; the engine adds buffs to it.
  const atkBucket = m ? m.atkBucket + atkPct : undefined;
  return { panel, sources, unsupported: [...new Set(warnings)], verified: changed ? 'approx' : 'exact', atkBucket };
}
