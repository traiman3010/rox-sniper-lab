// Enchant ranking: builds candidate trials and scores engine results.
// Candidates only swap Enchant picks; stats go through equipment-stats.ts
// (eligibility, awakening tier) and damage through the engine, as a trial does.
import type { BuildInput, Catalog, EnchantPick, GearPick, SimResult } from "./types";

/** Same set as equipment-stats.ts ENCHANT_SLOTS (awakening counts these). */
export const ENCHANT_SLOTS = ["weapon", "offhand", "armor", "cloak", "shoes", "acc1", "acc2", "talisman"];
/** Enchant city tiers in the owner's order (8 Nov); cities in one tier are equal. */
export const ENCHANT_CITY_TIERS: readonly (readonly string[])[] = [
  ["Prontera"],
  ["Morroc", "Einbroch"],
  ["Izlude", "Alberta"],
  ["Payon"],
  ["Geffen"],
  ["Glast Heim"],
  ["Comodo"],
  ["Umbala"],
  ["Juno"],
  ["Rachel"],
  ["Veins"],
];
/** Enchant cities in the owner's order (ENCHANT_CITY_TIERS flattened). */
export const ENCHANT_CITY_ORDER = ENCHANT_CITY_TIERS.flat();
/** Tier of a city (unknown cities sort last). */
export const cityTier = (city: string) => {
  const i = ENCHANT_CITY_TIERS.findIndex((t) => t.includes(city));
  return i < 0 ? ENCHANT_CITY_TIERS.length : i;
};
/** Sort libraries by city tier, then by library id. */
export const byCityOrder = <T extends { city: string; id: number }>(a: T, b: T) =>
  cityTier(a.city) - cityTier(b.city) || ENCHANT_CITY_ORDER.indexOf(a.city) - ENCHANT_CITY_ORDER.indexOf(b.city) || a.id - b.id;
/** Last city a row can move to when it is not already past this point. */
const CITY_LIMIT = cityTier("Geffen");
export const ENCHANT_CITY_NOTE = "Enchant: แถวที่อยู่เมืองหลัง Geffen แนะนำเฉพาะเมืองเดิม · แถวอื่นไม่เกิน Geffen";
/**
 * Cities a row may be offered: only its own city once past Geffen, otherwise
 * Prontera, Morroc/Einbroch, Izlude/Alberta, Payon and Geffen (also for empty rows and rows whose library is unknown).
 */
export function allowedCities(catalog: Catalog, g: GearPick, row: number): readonly string[] {
  const pick = g.enchants.find((e) => e.row === row);
  const city = pick?.propertyId ? catalog.libraries.find((l) => l.id === pick.libraryId)?.city : undefined;
  if (city && cityTier(city) > CITY_LIMIT) return [city];
  return ENCHANT_CITY_ORDER.filter((x) => cityTier(x) <= CITY_LIMIT);
}
export type RowChoice = 0 | 1 | 2 | "all";
export interface RankOption {
  key: string;
  propertyId: number;
  label: string;
  percentage: boolean;
  /** Short text: value and city for one piece, or how many pieces/rows for a set. */
  detail: string;
  build: BuildInput;
  current: boolean;
  /** Pieces changed (set mode) or 1. */
  pieces: number;
}
export interface RankRow {
  option: RankOption;
  totalPct: number;
  split: { normal: number; falcon: number; other: number };
  /** Main source whose hits sit on the per-hit cap and absorb the gain. */
  cap: { label: string; share: number } | null;
  error?: string;
}

const rowsOf = (row: RowChoice) => (row === "all" ? [0, 1, 2] : [row]);
const sameRows = (a: EnchantPick[], b: EnchantPick[]) =>
  JSON.stringify([...a].sort((x, y) => x.row - y.row)) === JSON.stringify([...b].sort((x, y) => x.row - y.row));

/** Best value per property for one row of one item, at the row's level, within allowedCities(). */
function rowChoices(catalog: Catalog, g: GearPick, row: number) {
  const item = catalog.items.find((i) => i.id === g.itemId);
  if (!item?.enchantGroup) return new Map<number, EnchantPick & { value: number; city: string; name: string; percentage: boolean }>();
  const level = g.enchants.find((e) => e.row === row)?.level || 15;
  const best = new Map<number, EnchantPick & { value: number; city: string; name: string; percentage: boolean }>();
  const cities = allowedCities(catalog, g, row);
  for (const lib of catalog.libraries) {
    if (lib.group !== item.enchantGroup || !cities.includes(lib.city)) continue;
    for (const a of lib.slots[row]?.attrs ?? []) {
      // Eligibility as equipment-stats: the value must exist at this level.
      const lv = Math.min(level, a.values.length);
      const value = a.values[lv - 1];
      if (value === undefined) continue;
      const old = best.get(a.propertyId);
      if (!old || value > old.value)
        best.set(a.propertyId, {
          row,
          libraryId: lib.id,
          propertyId: a.propertyId,
          level: lv,
          value,
          city: lib.city,
          name: a.name,
          percentage: a.percentage,
        });
    }
  }
  return best;
}
const fmt = (v: number, pct: boolean) =>
  `+${Number(v.toFixed(2))}${pct ? "%" : ""}`;
const withPicks = (build: BuildInput, slot: string, picks: EnchantPick[]): BuildInput => ({
  ...build,
  gear: build.gear.map((g) => (g.slot === slot ? { ...g, enchants: picks } : g)),
});
const replaceRows = (g: GearPick, picks: EnchantPick[]) => [
  ...g.enchants.filter((e) => !picks.some((p) => p.row === e.row)),
  ...picks,
].sort((a, b) => a.row - b.row);

/** Every property this slot's row (or all three rows) can take, best allowed city each. */
export function pieceOptions(catalog: Catalog, build: BuildInput, slot: string, row: RowChoice): RankOption[] {
  const g = build.gear.find((x) => x.slot === slot);
  if (!g) return [];
  const perRow = rowsOf(row).map((r) => rowChoices(catalog, g, r));
  const ids = [...new Set(perRow.flatMap((m) => [...m.keys()]))];
  const out: RankOption[] = [];
  for (const id of ids) {
    // "All rows" only offers a property every row can take.
    if (!perRow.every((m) => m.has(id))) continue;
    const picks = perRow.map((m) => m.get(id)!);
    const next = replaceRows(g, picks.map(({ row, libraryId, propertyId, level }) => ({ row, libraryId, propertyId, level })));
    const p = picks[0];
    out.push({
      key: `piece:${id}`,
      propertyId: id,
      label: p.name,
      percentage: p.percentage,
      detail:
        picks.length > 1
          ? `${picks.map((x) => fmt(x.value, x.percentage)).join(" / ")} · 3 ช่อง`
          : `${fmt(p.value, p.percentage)} · ${p.city} · Lv.${p.level}`,
      build: withPicks(build, slot, next),
      current: sameRows(next, g.enchants),
      pieces: 1,
    });
  }
  return withCurrent(out, build, slot, row, catalog);
}

/** One property on every eligible slot at once (e.g. all DEX vs all Neutral). */
export function setOptions(catalog: Catalog, build: BuildInput, row: RowChoice): RankOption[] {
  const slots = build.gear.filter((g) => ENCHANT_SLOTS.includes(g.slot) && catalog.items.find((i) => i.id === g.itemId)?.enchantGroup);
  const tables = slots.map((g) => ({ g, rows: rowsOf(row).map((r) => rowChoices(catalog, g, r)) }));
  const ids = [...new Set(tables.flatMap((t) => t.rows.flatMap((m) => [...m.keys()])))];
  const out: RankOption[] = [];
  for (const id of ids) {
    let next = build, pieces = 0, rowsSet = 0, label = "", percentage = false;
    for (const { g, rows } of tables) {
      const picks = rows.map((m) => m.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
      if (!picks.length) continue;
      pieces++;
      rowsSet += picks.length;
      label ||= picks[0].name;
      percentage = picks[0].percentage;
      next = withPicks(next, g.slot, replaceRows(g, picks.map(({ row, libraryId, propertyId, level }) => ({ row, libraryId, propertyId, level }))));
    }
    if (!pieces) continue;
    out.push({
      key: `set:${id}`,
      propertyId: id,
      label,
      percentage,
      detail: `ใส่ได้ ${pieces}/${slots.length} ชิ้น${row === "all" ? ` · ${rowsSet} ช่อง` : ""}`,
      build: next,
      current: JSON.stringify(next.gear) === JSON.stringify(build.gear),
      pieces,
    });
  }
  return out.sort((a, b) => b.pieces - a.pieces);
}

/** Keeps the current pick as its own 0% row when no best-city option equals it. */
function withCurrent(out: RankOption[], build: BuildInput, slot: string, row: RowChoice, catalog: Catalog) {
  if (out.some((o) => o.current)) return out;
  const g = build.gear.find((x) => x.slot === slot)!;
  const picks = g.enchants.filter((e) => rowsOf(row).includes(e.row) && e.propertyId);
  if (!picks.length) return out;
  const lib = catalog.libraries.find((l) => l.id === picks[0].libraryId);
  const attr = lib?.slots[picks[0].row]?.attrs.find((a) => a.propertyId === picks[0].propertyId);
  return [
    {
      key: "current",
      propertyId: picks[0].propertyId,
      label: attr?.name ?? `สเตท ${picks[0].propertyId}`,
      percentage: !!attr?.percentage,
      detail: `${attr ? fmt(attr.values[picks[0].level - 1] ?? 0, attr.percentage) : ""} · ${lib?.city ?? ""}`,
      build,
      current: true,
      pieces: 1,
    },
    ...out,
  ];
}

export const sourceGroup = (id: string) =>
  id === "normal" ? "normal" : id.startsWith("bird:") ? "falcon" : "other";
const GROUP_LABEL = { normal: "ธรรมดา", falcon: "นก", other: "อื่น" } as const;

/** DPM % vs the reference, split by source so the parts add up to the total. */
export function scoreOption(option: RankOption, ref: SimResult, next: SimResult): RankRow {
  const split = { normal: 0, falcon: 0, other: 0 };
  const ids = new Set([...ref.sources, ...next.sources].map((s) => s.id));
  for (const id of ids) {
    const a = ref.sources.find((s) => s.id === id)?.total ?? 0,
      b = next.sources.find((s) => s.id === id)?.total ?? 0;
    split[sourceGroup(id)] += ref.total ? ((b - a) / ref.total) * 100 : 0;
  }
  const totalPct = ref.total ? ((next.total - ref.total) / ref.total) * 100 : 0;
  // Cap: this option pushes more hits of a meaningful source (≥5% of damage)
  // onto the per-hit cap, so part of its gain is cut. Sources already fully
  // capped before are the same for every option: see alreadyCapped().
  let cap: RankRow["cap"] = null;
  for (const s of next.sources) {
    const capped = s.cappedShare ?? 0,
      before = ref.sources.find((r) => r.id === s.id)?.cappedShare ?? 0;
    if (s.share < 0.05 || capped - before < 0.01) continue;
    if (!cap || capped > cap.share) cap = { label: sourceLabel(s), share: capped };
  }
  return { option, totalPct, split, cap };
}
const sourceLabel = (s: { id: string; label: string }) =>
  `${GROUP_LABEL[sourceGroup(s.id)]}${sourceGroup(s.id) === "other" ? ` · ${s.label}` : ""}`;
/** Sources (≥5% of damage) whose hits are almost all at the cap already. */
export const alreadyCapped = (ref: SimResult) =>
  ref.sources
    .filter((s) => s.share >= 0.05 && (s.cappedShare ?? 0) >= 0.99)
    .map((s) => s.label.replace("Shadow · ", ""));
export const sortRows = (rows: RankRow[]) =>
  [...rows].sort((a, b) => (a.error ? 1 : 0) - (b.error ? 1 : 0) || b.totalPct - a.totalPct || Number(b.option.current) - Number(a.option.current));
/** Below this the option does not move damage (rounding noise). */
export const NO_EFFECT_PCT = 0.005;
