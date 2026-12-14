// Divinity (8 rune pieces) -> plain stat totals. Stats only: the projection to
// the panel happens in equipment-stats.ts as a delta against the captured
// pieces, like gear. Slot 1 and slot 8 Flash are combat effects (CombatEffects.spear / flash);
// labels (tags) and label sets have no formula (see NOT_COUNTED).
import type {
  BuildInput,
  Catalog,
  DivinityData,
  DivinityPiece,
  PresetSnapshot,
} from "./types";

export const PART_NAMES: Record<number, string> = {
  1: "Spear of Eternity",
  2: "Thunderous Hammer",
  3: "Blade of Godslayer",
  4: "Wolf Shackles",
  5: "Stormrage Halberd",
  6: "Chanter's Harp",
  7: "Bow of Winter",
  8: "Reaper's Scythe",
};
export const QUALITY_NAMES: Record<number, string> = {
  2: "หายาก",
  3: "ระดับสูง",
  4: "ตำนาน",
};
export const attrText = (d: DivinityData, id: number, v: number) =>
  `${d.attrs[id]?.name ?? `สเตท ${id}`} ${v > 0 ? "+" : "−"}${Number(Math.abs(v).toFixed(2))}${d.attrs[id]?.pct ? "%" : ""}`;
export const rowText = (d: DivinityData, attrs: [number, number][]) =>
  attrs.map(([id, v]) => attrText(d, id, v)).join(" / ");
export const typeOf = (d: DivinityData, id: number) =>
  d.types.find((t) => t.id === id);
export const typesForPart = (d: DivinityData, part: number) =>
  d.types.filter((t) => t.part === part).sort((a, b) => a.quality - b.quality);
export const maxLevel = (d: DivinityData, quality: number) =>
  d.levels[quality]?.max ?? 7;

/** Deputy rows a piece holds at this level: first count + one per "new" level. */
export function deputyCount(d: DivinityData, typeId: number, level: number) {
  const t = typeOf(d, typeId);
  if (!t) return 0;
  const q = d.levels[t.quality];
  return t.deputyFirst + (q?.newDeputy.filter((l) => l <= level).length ?? 0);
}
export const lightAllowed = (d: DivinityData, p: DivinityPiece) => {
  const t = typeOf(d, p.typeId);
  return !!t?.lightId && !!d.levels[t.quality]?.light.some((l) => l <= p.level);
};

/** Throws on anything the catalog cannot back; never substitutes zero. */
export function pieceAttributes(d: DivinityData, p: DivinityPiece) {
  const t = typeOf(d, p.typeId);
  if (!t || t.part !== p.part) throw Error(`Divinity ช่อง ${p.part}: ไม่พบชนิด ${p.typeId}`);
  if (!Number.isInteger(p.level) || p.level < 0 || p.level > maxLevel(d, t.quality))
    throw Error(`${t.name}: เลเวล ${p.level} ไม่ถูกต้อง`);
  const main = d.main[`${t.part}:${t.quality}:${p.level}`];
  if (!main) throw Error(`${t.name}: ไม่มีสเตทหลักเลเวล ${p.level}`);
  if (p.deputyIds.length > deputyCount(d, t.id, p.level))
    throw Error(`${t.name}: สเตทรองเกินจำนวนของเลเวล ${p.level}`);
  const pool = d.deputies[t.deputyPool] ?? [];
  const rows: [number, number][] = [...main];
  for (const id of p.deputyIds) {
    const row = pool.find((r) => r.id === id);
    if (!row) throw Error(`${t.name}: สเตทรอง ${id} ไม่อยู่ในกลุ่มของคุณภาพนี้`);
    rows.push(...row.attrs);
  }
  return rows;
}
export function divinityTotals(d: DivinityData, pieces: DivinityPiece[]) {
  const out: Record<number, number> = {};
  const parts = new Set<number>();
  for (const p of pieces) {
    if (parts.has(p.part)) throw Error(`Divinity ช่องซ้ำ: ${p.part}`);
    parts.add(p.part);
    for (const [id, v] of pieceAttributes(d, p)) out[id] = (out[id] ?? 0) + v;
  }
  return out;
}

/**
 * Keeps a piece valid after its quality or level changes: deputies map to the
 * same row of the new quality's pool (30038 -> 20038), extra rows are dropped
 * (the game adds them in order), labels are trimmed, Flash needs max level.
 */
export function normalizePiece(d: DivinityData, p: DivinityPiece): DivinityPiece {
  const t = typeOf(d, p.typeId)!;
  const level = Math.max(0, Math.min(maxLevel(d, t.quality), p.level));
  const pool = d.deputies[t.deputyPool] ?? [];
  const deputyIds = p.deputyIds
    .map((id) => pool.find((r) => r.id % 10000 === id % 10000)?.id)
    .filter((id): id is number => !!id)
    .slice(0, deputyCount(d, t.id, level));
  const labels = p.labels
    .map((l) => (t.labels.includes(l) ? l : t.labels.find((x) => Math.floor(x / 100) === Math.floor(l / 100))))
    .filter((l): l is number => !!l)
    .slice(0, t.labelNum);
  const next = { ...p, level, deputyIds, labels };
  return { ...next, light: p.light && lightAllowed(d, next) };
}

/**
 * Effects with no formula, with the reason. Every label and label set acts on
 * MVP affixes (Electrify, Vortex, Judgment monsters, affix summons...) or is
 * defensive/MSPD; the targets have no affixes, so none moves damage here.
 * Flash on slots 1-7 is a proc the engine does not model (slot 8 is measured).
 */
export const NOT_COUNTED = [
  { name: "ป้าย (ทุกตัว)", why: "ลดผล affix ของ MVP/MINI หรือเพิ่ม MSPD · เป้าทดสอบไม่มี affix" },
  { name: "เซต Annihilation 3/6", why: "Final DMG สะสมเมื่อตีมอนที่ affix สร้างขึ้น · ไม่มีในเป้าทดสอบ" },
  { name: "เซต Judgment 6", why: "Final DMG +15% เฉพาะมอนที่มี affix Judgment" },
  { name: "เซต Prophet / Ark / Revelation / Curse Breaker / Judgment 3", why: "ป้องกัน ฟื้นฟู MSPD หรือล้างดีบัฟ · ไม่มีผลกับดาเมจ" },
  { name: "Flash ช่อง 6", why: "proc ตามโอกาส (Hammer of God) · ยังไม่มีกลไกในเครื่องคำนวณ" },
  { name: "Flash ช่อง 2–5, 7", why: "ทำงานเมื่อโดนตี/ถูกฮีล หรือกันดีบัฟ · ไม่มีผลกับดาเมจหุ่น" },
];
/** Label sets by group (3/6 pieces). No formula: see NOT_COUNTED. */
export function suitSummary(d: DivinityData, pieces: DivinityPiece[]) {
  const counts = new Map<number, number>();
  for (const p of pieces)
    for (const id of p.labels) {
      const g = d.labels.find((l) => l.id === id)?.group;
      if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
    }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([group, count]) => ({
      group,
      name: d.groups[group] ?? `กลุ่ม ${group}`,
      count,
      active: d.suits.filter((s) => s.group === group && count >= s.need),
    }));
}

/** Captured pieces for a snapshot, matched by its capture timestamp. */
export function capturedPieces(d: DivinityData | undefined, snapshot: PresetSnapshot) {
  const row = d?.captured.find(
    (c) => c.size === snapshot.id && c.captured === snapshot.baseline.captured,
  );
  return row && structuredClone(row.pieces);
}
/** Adds the captured Divinity to a snapshot base that predates this feature. */
export function withCapturedDivinity(
  d: DivinityData | undefined,
  snapshot: PresetSnapshot,
): PresetSnapshot {
  if (snapshot.baseline.build.divinity) return snapshot;
  const pieces = capturedPieces(d, snapshot);
  return pieces
    ? { ...snapshot, baseline: { ...snapshot.baseline, build: { ...snapshot.baseline.build, divinity: pieces } } }
    : snapshot;
}
/** A trial without Divinity (older drafts/saves) starts from the base pieces. */
export function withBaseDivinity(trial: BuildInput, base: BuildInput): BuildInput {
  return trial.divinity || !base.divinity
    ? trial
    : { ...trial, divinity: structuredClone(base.divinity) };
}
export const sameDivinity = (a?: DivinityPiece[], b?: DivinityPiece[]) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export function divinityReady(c: Catalog, build: BuildInput) {
  return !!(c.divinity && c.baseline.build.divinity && build.divinity);
}
