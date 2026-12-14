// What the character really owns, read from data/local-character.json (read only):
// the Enchant library (every Enchant set with its active and backup lines), the
// bag cards and, through divinity-ui.json, the owned Divinity pieces. No stat or
// damage math here: lines become ordinary EnchantPick rows that equipment-stats.ts
// checks and converts exactly like the captured ones.
import type { BuildInput, Catalog, EnchantPick, GearPick } from "./types";

/** Game slot number -> UI slot id (same map as presets.ts convertPreset). */
export const GAME_SLOTS: Record<number, string> = {
  0: "weapon",
  1: "offhand",
  2: "armor",
  3: "cloak",
  4: "shoes",
  5: "acc1",
  6: "acc2",
  7: "head",
  8: "face",
  9: "mouth",
  10: "back",
  12: "outfit",
  13: "talisman",
};

export interface OwnedLine {
  row: number;
  pick: EnchantPick;
  name: string;
  value: number;
  percentage: boolean;
  city: string;
}
export interface OwnedEnchant {
  /** Short display id: last 5 digits of the record uid. */
  key: string;
  equipmentType: number;
  /** UI slot ids the set may go on. */
  slots: string[];
  twoHanded: boolean;
  /** Index = row 0..2; null = empty row. */
  active: (OwnedLine | null)[];
  backup: (OwnedLine | null)[];
  /** Lines that could not be matched to the Enchant tables (never counted as zero). */
  unresolved: string[];
  /** Captured preset use: size -> UI slot id. */
  usedBy: Record<string, string>;
}
export interface OwnedCard {
  id: number;
  name: string;
  amount: number;
}
export interface OwnedInventory {
  captured: string;
  enchants: OwnedEnchant[];
  bagCards: OwnedCard[];
  /** What the character file does not hold, shown to the owner. */
  missing: string[];
  notes: string[];
}

interface RawLine {
  position: number;
  id: number;
  level: number;
  libraryId: number;
  empty: boolean;
  resolved: boolean;
  attrId: number | null;
  rawValue: number | null;
  displayValue: number | null;
}
interface RawRecord {
  uid: string;
  equipmentType: number;
  eligibleSlots: number[] | null;
  occupiesAllSlots: boolean | null;
  activeLines: RawLine[];
  backupLines: RawLine[];
  usedBy?: { size: string; slot: number }[];
}
export interface RawCharacter {
  characterUid?: string;
  inventoryCounts?: { equipmentRecords?: number; enchantCards?: number; divinity?: number };
  enchantLibrary?: { source?: { timestampUtc?: string }; count?: number; records: RawRecord[] } | null;
  bagCards?: { id: number; amount: number | null; name?: { en?: string } }[];
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

/** One captured line -> an EnchantPick the Enchant tables accept, or a reason it cannot be. */
function readLine(catalog: Catalog, l: RawLine): OwnedLine | string | null {
  if (l.empty || (!l.id && !l.level)) return null;
  const row = l.position - 1;
  const lib = catalog.libraries.find((x) => x.id === l.libraryId);
  const attr = lib?.slots[row]?.attrs.find((a) => a.propertyId === l.attrId);
  const value = attr?.values[l.level - 1];
  if (!lib || !attr || value === undefined || !l.resolved || l.attrId == null)
    return `แถว ${l.position}: Enchant ${l.id} Lv.${l.level} ไม่มีในตาราง`;
  // The file keeps percentages as fractions (0.084) and the tables as display units (8.4).
  if (l.displayValue != null && !close(l.displayValue, value) && !close((l.rawValue ?? NaN) * 100, value))
    return `แถว ${l.position}: ค่า ${l.displayValue} ไม่ตรงตาราง (${value})`;
  return {
    row,
    pick: { row, libraryId: l.libraryId, propertyId: l.attrId, level: l.level },
    name: attr.name,
    value,
    percentage: attr.percentage,
    city: lib.city,
  };
}

export function parseOwnedInventory(raw: RawCharacter, catalog: Catalog): OwnedInventory {
  if (raw.characterUid && catalog.characterUid && String(raw.characterUid) !== String(catalog.characterUid))
    throw Error("ไฟล์ตัวละครไม่ใช่ตัวเดียวกับแค็ตตาล็อก");
  const missing: string[] = [];
  const notes: string[] = [];
  const library = raw.enchantLibrary;
  const enchants: OwnedEnchant[] = [];
  if (!library?.records?.length) missing.push("คลัง Enchant: ไม่มีในไฟล์ตัวละคร");
  else {
    const uids = new Set<string>();
    for (const r of library.records) {
      if (uids.has(r.uid)) throw Error(`คลัง Enchant มี UID ซ้ำ ${r.uid}`);
      uids.add(r.uid);
      if (r.activeLines?.length !== 3 || r.backupLines?.length !== 3) throw Error("บรรทัด Enchant ในคลังไม่ครบ 3 แถว");
      const unresolved: string[] = [];
      const lines = (rows: RawLine[], kind: string) =>
        rows.map((l) => {
          const out = readLine(catalog, l);
          if (typeof out === "string") {
            unresolved.push(`${kind} ${out}`);
            return null;
          }
          return out;
        });
      enchants.push({
        key: r.uid.slice(-5),
        equipmentType: r.equipmentType,
        slots: (r.eligibleSlots ?? []).map((s) => GAME_SLOTS[s]).filter(Boolean),
        twoHanded: !!r.occupiesAllSlots,
        active: lines(r.activeLines, "ใช้อยู่"),
        backup: lines(r.backupLines, "สำรอง"),
        unresolved,
        usedBy: Object.fromEntries((r.usedBy ?? []).filter((u) => GAME_SLOTS[u.slot]).map((u) => [u.size, GAME_SLOTS[u.slot]])),
      });
    }
    if (library.count != null && library.count !== library.records.length)
      notes.push(`คลัง Enchant: ไฟล์บอก ${library.count} ชุด อ่านได้ ${library.records.length}`);
    const bad = enchants.filter((e) => e.unresolved.length);
    if (bad.length) notes.push(`Enchant ${bad.length} ชุดมีบรรทัดที่ถอดไม่ได้ จึงไม่นำบรรทัดนั้นมาใช้`);
  }
  // Same card id can sit in several bag stacks; amounts add up.
  const cards = new Map<number, OwnedCard>();
  if (!raw.bagCards) missing.push("การ์ดในกระเป๋า: ไม่มีในไฟล์ตัวละคร");
  for (const c of raw.bagCards ?? []) {
    const known = catalog.cards.find((k) => k.id === c.id);
    if (!known) {
      notes.push(`การ์ด ${c.id} ไม่มีในแค็ตตาล็อก จึงไม่นำมาใช้`);
      continue;
    }
    const amount = Number.isSafeInteger(c.amount) && c.amount! > 0 ? c.amount! : 0;
    if (!amount) {
      notes.push(`${known.name}: ไม่มีจำนวนในไฟล์ จึงไม่นำมาใช้`);
      continue;
    }
    const old = cards.get(c.id);
    cards.set(c.id, { id: c.id, name: known.name, amount: (old?.amount ?? 0) + amount });
  }
  const gear = raw.inventoryCounts?.equipmentRecords;
  missing.push(
    `อุปกรณ์ในกระเป๋า/คลัง: ไฟล์มีแค่จำนวน${gear ? ` (${gear} รายการ)` : ""} ไม่มีรายชื่อ ไอดี รีไฟน์ หรือการ์ด จึงไม่สลับอุปกรณ์`,
    "การ์ดที่ติดอยู่ในอุปกรณ์ที่ไม่ได้ใส่ (เช่น ในชุดพรีเซตอื่น): ไม่มีในไฟล์ จึงใช้เฉพาะการ์ดในกระเป๋า + การ์ดบนชุดที่ใส่",
    "ดาวการ์ดในกระเป๋า: ไม่มีในไฟล์ จึงคิดที่ ★0 เหมือนการ์ดที่ใส่อยู่",
  );
  return {
    captured: library?.source?.timestampUtc ?? "",
    enchants,
    bagCards: [...cards.values()],
    missing,
    notes,
  };
}

const samePick = (a?: EnchantPick, b?: EnchantPick) =>
  (!a?.propertyId && !b?.propertyId) ||
  (!!a && !!b && a.row === b.row && a.libraryId === b.libraryId && a.propertyId === b.propertyId && a.level === b.level);
const rowPick = (g: GearPick, row: number) => g.enchants.find((e) => e.row === row && (e.propertyId || e.level));

/** Rows of a set with a per-row choice of backup (true) or active (false). */
export function enchantPicks(e: OwnedEnchant, useBackup: boolean[]): EnchantPick[] {
  const out: EnchantPick[] = [];
  for (const row of [0, 1, 2]) {
    const line = useBackup[row] && e.backup[row] ? e.backup[row] : e.active[row];
    if (line) out.push({ ...line.pick });
  }
  return out;
}
/** Rows whose backup line exists and can be used. */
export const backupRows = (e: OwnedEnchant) => [0, 1, 2].filter((r) => !!e.backup[r]);

/** Which owned set (and which rows on backup) a piece's Enchant rows are, if any. */
export function matchEnchant(
  inv: OwnedInventory,
  catalog: Catalog,
  g: GearPick,
  presetSize?: string,
): { set: OwnedEnchant; useBackup: boolean[] } | null {
  const item = catalog.items.find((i) => i.id === g.itemId);
  if (!item) return null;
  const fits = (e: OwnedEnchant) => e.equipmentType === item.type && e.slots.includes(g.slot) && !e.unresolved.length;
  const read = (e: OwnedEnchant) => {
    const useBackup = [0, 1, 2].map((row) => {
      const now = rowPick(g, row);
      if (samePick(now, e.active[row]?.pick)) return false;
      if (e.backup[row] && samePick(now, e.backup[row]!.pick)) return true;
      return null;
    });
    return useBackup.every((x) => x !== null) ? { set: e, useBackup: useBackup as boolean[] } : null;
  };
  // Prefer the set the captured preset says is on this slot (two sets can hold identical rows).
  const used = presetSize ? inv.enchants.find((e) => fits(e) && e.usedBy[presetSize] === g.slot) : undefined;
  const first = used && read(used);
  if (first) return first;
  for (const e of inv.enchants) {
    if (!fits(e) || e === used) continue;
    const m = read(e);
    if (m && !m.useBackup.some(Boolean)) return m;
  }
  for (const e of inv.enchants) {
    if (!fits(e) || e === used) continue;
    const m = read(e);
    if (m) return m;
  }
  return null;
}

/** Owned sets this piece can take (same equipment type and slot), the one on it first. */
export function setsForPiece(inv: OwnedInventory, catalog: Catalog, g: GearPick): OwnedEnchant[] {
  const item = catalog.items.find((i) => i.id === g.itemId);
  if (!item?.enchantGroup) return [];
  return inv.enchants.filter((e) => e.equipmentType === item.type && e.slots.includes(g.slot) && !e.unresolved.length);
}

/** Puts an owned set on one piece of a build. */
export function withEnchantSet(build: BuildInput, slot: string, e: OwnedEnchant, useBackup = [false, false, false]): BuildInput {
  return {
    ...build,
    gear: build.gear.map((g) => (g.slot === slot ? { ...g, enchants: enchantPicks(e, useBackup) } : g)),
  };
}

/** Text of one line for the UI. */
export const lineText = (l: OwnedLine | null) =>
  l ? `${l.name} ${l.value > 0 ? "+" : ""}${Number(l.value.toFixed(2))}${l.percentage ? "%" : ""} Lv.${l.pick.level}` : "ว่าง";
