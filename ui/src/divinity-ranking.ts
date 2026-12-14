// Divinity ranking: candidate trials for one slot (or all 8), scored with the
// same engine run and scoreOption() as the Enchant ranking. Candidates keep the
// piece's quality and level: deputy rows from its own pool (deputyCount rows),
// pieces from the owned list, and Flash on slots 1 and 8 (CombatEffects.spear / flash).
import type { BuildInput, DivinityData, DivinityPiece } from "./types";
import type { RankOption, RankRow } from "./enchant-ranking";
import { NO_EFFECT_PCT } from "./enchant-ranking";
import {
  PART_NAMES,
  QUALITY_NAMES,
  deputyCount,
  lightAllowed,
  rowText,
  typeOf,
} from "./divinity";

/** The only Flash the engine models (Final DMG +84, measured on Large). */
export const FLASH_PART = 8;
export const SPEAR_PART = 1;

const pieceOf = (build: BuildInput, part: number) =>
  build.divinity!.find((p) => p.part === part)!;
const samePiece = (a: DivinityPiece, b: DivinityPiece) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Puts a piece into the build. When slot 1 or 8 Flash changes and the trial has an
 * explicit choice for it, that choice follows the piece (otherwise defaultCombat
 * already reads it from the piece).
 */
export function withPiece(build: BuildInput, piece: DivinityPiece): BuildInput {
  const old = pieceOf(build, piece.part);
  const next = {
    ...build,
    divinity: build.divinity!.map((p) => (p.part === piece.part ? piece : p)),
  };
  if (piece.part === FLASH_PART && old.light !== piece.light && build.combat?.flash !== undefined)
    next.combat = { ...build.combat, flash: piece.light };
  if (piece.part === SPEAR_PART && old.light !== piece.light && build.combat?.spear !== undefined)
    next.combat = { ...build.combat, spear: piece.light };
  return next;
}

const option = (
  build: BuildInput,
  piece: DivinityPiece,
  key: string,
  label: string,
  detail: string,
): RankOption => ({
  key,
  propertyId: 0,
  label,
  percentage: false,
  detail,
  build: withPiece(build, piece),
  current: samePiece(piece, pieceOf(build, piece.part)),
  pieces: 1,
});

/** Every pool row for deputy row `index` of one piece (rows held elsewhere on the piece are skipped). */
export function deputyOptions(d: DivinityData, build: BuildInput, part: number, index: number): RankOption[] {
  const p = pieceOf(build, part), t = typeOf(d, p.typeId);
  if (!t || index >= deputyCount(d, t.id, p.level)) return [];
  const out: RankOption[] = [];
  for (const r of d.deputies[t.deputyPool] ?? []) {
    if (p.deputyIds.some((id, i) => id === r.id && i !== index)) continue;
    const ids = [...p.deputyIds];
    if (index < ids.length) ids[index] = r.id;
    else ids.push(r.id);
    out.push(option(build, { ...p, deputyIds: ids }, `row:${r.id}`, rowText(d, r.attrs), `สเตทรองแถว ${index + 1}`));
  }
  // An empty row is the current choice.
  if (index >= p.deputyIds.length)
    out.unshift({ ...option(build, p, "row:empty", "ว่าง", `สเตทรองแถว ${index + 1}`), current: true });
  return out;
}

/** Owned pieces for this slot (any quality/level, as they are), one per distinct piece. */
export function ownedOptions(d: DivinityData, build: BuildInput, part: number): RankOption[] {
  const seen = new Set<string>();
  const out: RankOption[] = [];
  for (const o of d.owned) {
    const key = JSON.stringify(o);
    if (o.part !== part || seen.has(key)) continue;
    seen.add(key);
    const t = typeOf(d, o.typeId);
    out.push(
      option(
        build,
        structuredClone(o),
        `owned:${seen.size}`,
        `จากคลัง: ${QUALITY_NAMES[t?.quality ?? 0]} Lv.${o.level}${o.light ? " · Flash" : ""}`,
        rowText(d, o.deputyIds.flatMap((id) => (d.deputies[t?.deputyPool ?? 0] ?? []).find((r) => r.id === id)?.attrs ?? [])),
      ),
    );
  }
  return out;
}

/** Flash on/off for slots 1 and 8 when the piece can hold it (Legendary Lv.7). */
export function flashOptions(d: DivinityData, build: BuildInput, part: number): RankOption[] {
  const p = pieceOf(build, part);
  if ((part !== FLASH_PART && part !== SPEAR_PART) || !lightAllowed(d, p)) return [];
  return [
    option(
      build,
      { ...p, light: !p.light },
      "flash",
      p.light ? "ปิด Flash" : "เปิด Flash",
      part === SPEAR_PART
        ? "ดาเมจต่อมอนสเตอร์/MVP/Mini/Boss ×1.84 ตัวคูณแยก · 6 วิ ทุก ~12–15 วิ"
        : "Final DMG +84% · 10 วิ ทุก ~24 วิ เมื่อธาตุเป้าตรงธาตุ Enhance สูงสุด",
    ),
  ];
}

/**
 * Probe builds for the value of each deputy row of one pool: one piece of that
 * pool is emptied, then holds just that row. Row value = total(row) − total(empty).
 * Rows add to the same Divinity totals on any piece of the pool, so one probe
 * piece serves all of them (interaction with the other 55 rows is approximate).
 */
export function rowProbes(d: DivinityData, build: BuildInput, pool: number) {
  const p = build.divinity!.find((x) => typeOf(d, x.typeId)?.deputyPool === pool);
  if (!p) return null;
  const empty = withPiece(build, { ...p, deputyIds: [] });
  return {
    pool,
    empty,
    rows: (d.deputies[pool] ?? []).map((r) => ({ id: r.id, build: withPiece(build, { ...p, deputyIds: [r.id] }) })),
  };
}
export const poolsOf = (d: DivinityData, build: BuildInput, parts: number[]) => [
  ...new Set(parts.map((part) => typeOf(d, pieceOf(build, part).typeId)?.deputyPool ?? 0).filter(Boolean)),
];

/**
 * Greedy best deputies for one piece at its quality/level: the top rows by
 * probe value (a row the piece already has wins a tie), kept in place where
 * possible. Not an exhaustive search over row combinations.
 */
export function bestDeputyOption(
  d: DivinityData,
  build: BuildInput,
  part: number,
  values: Map<number, number>,
): RankOption | null {
  const p = pieceOf(build, part), t = typeOf(d, p.typeId);
  if (!t) return null;
  const n = deputyCount(d, t.id, p.level);
  const pool = d.deputies[t.deputyPool] ?? [];
  const has = (id: number) => p.deputyIds.includes(id);
  const top = [...pool]
    .sort((a, b) => (values.get(b.id) ?? 0) - (values.get(a.id) ?? 0) || Number(has(b.id)) - Number(has(a.id)))
    .slice(0, n)
    .map((r) => r.id);
  const keep = p.deputyIds.map((id) => (top.includes(id) ? id : 0));
  const add = top.filter((id) => !keep.includes(id));
  const ids = [...keep.map((id) => id || add.shift()!), ...add].filter(Boolean).slice(0, n);
  const next = { ...p, deputyIds: ids };
  const out = ids.filter((id) => !has(id)), gone = p.deputyIds.filter((id) => !ids.includes(id));
  const text = (id: number) => rowText(d, pool.find((r) => r.id === id)?.attrs ?? []);
  return option(
    build,
    next,
    "best-rows",
    `สเตทรองดีที่สุด ${n} แถว`,
    out.length
      ? `ใส่ ${out.map(text).join(", ")} · ถอด ${gone.map(text).join(", ") || "—"}`
      : "แถวที่มีอยู่ดีที่สุดแล้ว",
  );
}

/** Whole-piece candidates of one slot: greedy best rows, owned pieces, Flash. */
export function pieceOptions(d: DivinityData, build: BuildInput, part: number, values: Map<number, number>) {
  const best = bestDeputyOption(d, build, part, values);
  const out = [...(best ? [best] : []), ...flashOptions(d, build, part), ...ownedOptions(d, build, part)];
  // The current piece as its own 0% row when no candidate equals it.
  if (!out.some((o) => o.current))
    out.unshift(option(build, pieceOf(build, part), "current", "ชิ้นที่ใส่อยู่", ""));
  return out;
}

/**
 * Greedy combo: each slot's best change (measured alone) put in together.
 * Returns null when no slot gains. The combo's total is measured again by the caller.
 */
export function comboOption(build: BuildInput, best: RankRow[]): RankOption | null {
  const gains = best.filter((r) => !r.error && !r.option.current && r.totalPct >= NO_EFFECT_PCT);
  if (!gains.length) return null;
  let next = build;
  for (const r of gains) {
    const changed = r.option.build.divinity!.find(
      (p, i) => !samePiece(p, build.divinity![i]),
    );
    if (changed) next = withPiece(next, changed);
  }
  return {
    key: "combo",
    propertyId: 0,
    label: `รวมตัวที่ดีที่สุดของ ${gains.length} ช่อง`,
    percentage: false,
    detail: gains.map((r) => r.option.label).join(" · "),
    build: next,
    current: false,
    pieces: gains.length,
  };
}

export const partLabel = (part: number) => `${part}. ${PART_NAMES[part]}`;
