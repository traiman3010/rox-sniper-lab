// Suggestions: one ranked list of upgrades (refine +1, Divinity, Enchant, cards)
// against the trial, keeping the best change of each slot/row/card hole. Every
// number is the same engine run and scoreOption() as the other rankings. Refine
// and Divinity are measured first because they take the fewest runs, so partial
// results are already useful when a run is cancelled.
import type { BuildInput, Card, Catalog, GearPick, Item, SimResult } from "./types";
import { EFFECT_CARD_IDS } from "./engine-bridge";
import { setsModelled } from "./card-sets";
import {
  ENCHANT_SLOTS,
  NO_EFFECT_PCT,
  alreadyCapped,
  pieceOptions as enchantOptions,
  scoreOption,
  sortRows,
  type RankOption,
  type RankRow,
} from "./enchant-ranking";
import {
  partLabel,
  pieceOptions as divinityOptions,
  poolsOf,
  rowProbes,
} from "./divinity-ranking";
import { typeOf } from "./divinity";

export type SuggestCategory = "refine" | "divinity" | "enchant" | "card";
export const CATEGORY_LABEL: Record<SuggestCategory, string> = {
  refine: "รีไฟน์",
  divinity: "Divinity",
  enchant: "Enchant",
  card: "การ์ด",
};
export const AVAILABILITY_LABEL = {
  owned: "มีในคลัง",
  catalog: "ในแค็ตตาล็อก",
  goal: "เป้าหมาย",
} as const;
export type Availability = keyof typeof AVAILABILITY_LABEL;

export interface SuggestOption extends RankOption {
  category: SuggestCategory;
  /** Slot/item/row the change is on. */
  where: string;
  /** Rows sharing a group compete; only the best one is listed. */
  group: string;
  availability?: Availability;
  /** Picked by a shortcut search (not every combination was tried). */
  greedy?: boolean;
  /** The gain may be overstated, and why. */
  caution?: string;
  /** Gain comes from a race/element bonus: it only holds on targets like this one. */
  targetOnly?: boolean;
}
export interface SuggestRow extends RankRow {
  option: SuggestOption;
}
export interface SuggestProgress {
  done: number;
  total: number;
  step: string;
  /** Gains so far; only set when the list is due a redraw. */
  rows?: SuggestRow[];
}
export interface SuggestOutcome {
  rows: SuggestRow[];
  /** Slots/rows/holes measured with no gain to offer. */
  noGain: number;
  failed: SuggestRow[];
  capped: string[];
  /** Effect-only cards skipped per piece at most: the engine counts none of their damage. */
  skippedCards: number;
  cancelled: boolean;
}

/** How many of a piece's best cards (measured on one hole) are tried on its other holes. */
export const SCREEN_KEEP = 6;
const SLICE_MS = 14;
const REDRAW_MS = 150;

const replaceGear = (build: BuildInput, slot: string, next: Partial<GearPick>): BuildInput => ({
  ...build,
  gear: build.gear.map((g) => (g.slot === slot ? { ...g, ...next } : g)),
});
const itemOf = (catalog: Catalog, g: GearPick) => catalog.items.find((i) => i.id === g.itemId);
/** Bonus DMG to a race or element (ids as equipment-stats.ts canonicalPanel). */
const isTargetStat = (id: number) => id >= 100 && id <= 119;
const slotTitle = (name: (slot: string) => string, slot: string, item: Item) =>
  `${name(slot)} · ${item.name}`;

/** Refine +1 on each piece with a refine table, up to the table's last level. */
export function refineCandidates(catalog: Catalog, build: BuildInput, slotName: (s: string) => string): SuggestOption[] {
  const out: SuggestOption[] = [];
  for (const g of build.gear) {
    const item = itemOf(catalog, g);
    if (!item || item.refineId == null) continue;
    const table = catalog.refineTables[item.refineId];
    if (!table?.[g.refine + 1]) continue;
    const next = replaceGear(build, g.slot, { refine: g.refine + 1 });
    // An explicit weapon-refine choice follows the piece (otherwise defaultCombat reads it).
    if (g.slot === "weapon" && build.combat?.weaponRefine !== undefined)
      next.combat = { ...build.combat, weaponRefine: build.combat.weaponRefine + 1 };
    out.push({
      key: `refine:${g.slot}`,
      propertyId: 0,
      label: `รีไฟน์ +${g.refine} → +${g.refine + 1}`,
      percentage: false,
      detail: `ตารางรีไฟน์ถึง +${table.length - 1}`,
      build: next,
      current: false,
      pieces: 1,
      category: "refine",
      where: slotTitle(slotName, g.slot, item),
      group: `refine:${g.slot}`,
    });
  }
  return out;
}

/** Best allowed city of every property for each Enchant row of each piece, keeping the row's level. */
export function enchantCandidates(catalog: Catalog, build: BuildInput, slotName: (s: string) => string): SuggestOption[] {
  const out: SuggestOption[] = [];
  for (const g of build.gear) {
    const item = itemOf(catalog, g);
    if (!item?.enchantGroup || !ENCHANT_SLOTS.includes(g.slot)) continue;
    for (const row of [0, 1, 2] as const) {
      const pick = g.enchants.find((e) => e.row === row);
      const now = pick?.propertyId
        ? (catalog.libraries.find((l) => l.id === pick.libraryId)?.slots[row]?.attrs.find((a) => a.propertyId === pick.propertyId)?.name ?? `สเตท ${pick.propertyId}`)
        : "ว่าง";
      for (const o of enchantOptions(catalog, build, g.slot, row)) {
        if (o.current) continue;
        out.push({
          ...o,
          key: `enchant:${g.slot}:${row}:${o.key}`,
          label: `${now} → ${o.label}`,
          category: "enchant",
          where: `${slotTitle(slotName, g.slot, item)} · ช่อง ${row + 1}`,
          group: `enchant:${g.slot}:${row}`,
          availability: "goal",
          targetOnly: isTargetStat(o.propertyId),
        });
      }
    }
  }
  return out;
}

const statText = (c: Card, star: number) =>
  (c.levels[star] ?? [])
    .map((p) => `${p.name} ${p.value > 0 ? "+" : ""}${Number(p.value.toFixed(2))}${p.percentage ? "%" : ""}`)
    .join(", ");
/** Text-only effects of a card the engine does not model (sets, procs, conditional damage). */
const hiddenEffect = (c: Card) =>
  !EFFECT_CARD_IDS.includes(c.id) && !setsModelled(c) && (!!c.description.trim() || c.setIds.length > 0 || !c.levels.length);

/** Card holes worth trying: filled ones plus one empty hole (empties are all the same). */
export function cardHoles(item: Item, g: GearPick): number[] {
  const cap = item.maxHoles + g.extraHoles;
  const out: number[] = [];
  let empty = false;
  for (let i = 0; i < cap; i++) {
    if (g.cards[i]?.id) out.push(i);
    else if (!empty) {
      out.push(i);
      empty = true;
    }
  }
  return out;
}

/** Cards this piece can hold at star 0, one per distinct stat line. Effect-only cards the engine ignores are left out. */
export function cardPool(catalog: Catalog, item: Item) {
  const seen = new Set<string>();
  const cards: Card[] = [];
  let skipped = 0;
  for (const c of catalog.cards) {
    if (!c.slots.some((s) => item.cardSlots.includes(s))) continue;
    const modeled = EFFECT_CARD_IDS.includes(c.id);
    if (!c.levels[0]?.length && !modeled) {
      skipped++;
      continue;
    }
    const sig = modeled ? `id:${c.id}` : JSON.stringify(c.levels[0]);
    if (seen.has(sig)) continue;
    seen.add(sig);
    cards.push(c);
  }
  return { cards, skipped };
}

function cardOption(
  catalog: Catalog,
  build: BuildInput,
  slotName: (s: string) => string,
  g: GearPick,
  item: Item,
  hole: number,
  card: Card,
  star: number,
): SuggestOption {
  const old = g.cards[hole]?.id ? catalog.cards.find((c) => c.id === g.cards[hole].id) : undefined;
  const cards = g.cards.map((c) => ({ ...c }));
  while (cards.length < hole) cards.push({ id: 0, star: 0 });
  cards[hole] = { id: card.id, star };
  const sameCard = old?.id === card.id;
  return {
    key: `card:${g.slot}:${hole}:${card.id}:${star}`,
    propertyId: 0,
    label: sameCard ? `${card.name} → ★` : `${old?.name ?? "ว่าง"} → ${card.name}${star ? " ★" : ""}`,
    percentage: false,
    detail: statText(card, star) + (card.description.trim() ? " · เอฟเฟกต์อื่นของการ์ดไม่ได้นับ" : ""),
    build: replaceGear(build, g.slot, { cards }),
    current: false,
    pieces: 1,
    category: "card",
    where: `${slotTitle(slotName, g.slot, item)} · การ์ดช่อง ${hole + 1}`,
    group: `card:${g.slot}:${hole}`,
    availability: sameCard ? "goal" : "catalog",
    greedy: true,
    targetOnly: (card.levels[star] ?? []).some((p) => isTargetStat(p.id)),
    caution:
      old && !sameCard && hiddenEffect(old)
        ? `${old.name} มีเอฟเฟกต์/เซตที่ไม่ได้คิด อาจเสียมากกว่านี้`
        : undefined,
  };
}

export interface CardPlan {
  g: GearPick;
  item: Item;
  /** Measured first with the whole pool; its best cards go on the other holes. */
  screenHole: number;
  otherHoles: number[];
  cards: Card[];
}
export function cardPlans(catalog: Catalog, build: BuildInput) {
  const plans: CardPlan[] = [];
  let skipped = 0;
  for (const g of build.gear) {
    const item = itemOf(catalog, g);
    if (!item) continue;
    const holes = cardHoles(item, g);
    if (!holes.length) continue;
    const pool = cardPool(catalog, item);
    skipped = Math.max(skipped, pool.skipped);
    const screenHole = holes.find((h) => !g.cards[h]?.id) ?? holes[0];
    plans.push({ g, item, screenHole, otherHoles: holes.filter((h) => h !== screenHole), cards: pool.cards });
  }
  return { plans, skipped };
}
/** Every card the plan tries on one hole, minus the one already there; ★ of the card in the hole is added. */
export function holeOptions(
  catalog: Catalog,
  build: BuildInput,
  slotName: (s: string) => string,
  plan: CardPlan,
  hole: number,
  cards: Card[],
): SuggestOption[] {
  const { g, item } = plan;
  const pick = g.cards[hole];
  const out = cards
    .filter((c) => c.id !== pick?.id)
    .map((c) => cardOption(catalog, build, slotName, g, item, hole, c, 0));
  const old = pick?.id ? catalog.cards.find((c) => c.id === pick.id) : undefined;
  if (old && old.levels[pick.star + 1]) out.push(cardOption(catalog, build, slotName, g, item, hole, old, pick.star + 1));
  return out;
}

/** Divinity of every part: greedy best rows, the best owned piece and Flash each compete apart. */
function divinityCandidates(
  catalog: Catalog,
  build: BuildInput,
  values: Map<number, Map<number, number>>,
): SuggestOption[] {
  const d = catalog.divinity;
  if (!d || !build.divinity) return [];
  return build.divinity.flatMap((p) => {
    const pool = typeOf(d, p.typeId)?.deputyPool ?? 0;
    return divinityOptions(d, build, p.part, values.get(pool) ?? new Map())
      .filter((o) => !o.current)
      .map((o): SuggestOption => {
        const owned = o.key.startsWith("owned:"),
          rows = o.key === "best-rows";
        return {
          ...o,
          key: `divinity:${p.part}:${o.key}`,
          category: "divinity",
          where: `Divinity ${partLabel(p.part)}`,
          group: `divinity:${p.part}:${owned ? "owned" : rows ? "rows" : "flash"}`,
          availability: owned ? "owned" : rows ? "goal" : undefined,
          greedy: rows,
        };
      });
  });
}

export interface RunArgs {
  catalog: Catalog;
  trial: BuildInput;
  sim: (build: BuildInput) => SimResult;
  slotName: (slot: string) => string;
  signal?: AbortSignal;
  onProgress?: (progress: SuggestProgress) => void;
}
const errorText = (e: unknown) => String(e).replace(/^Error: /, "");

/** Measures everything in short slices. The trial's own run failing throws; any other failure becomes a row. */
export async function runSuggestions({ catalog, trial, sim, slotName, signal, onProgress }: RunArgs): Promise<SuggestOutcome> {
  const ref = sim(trial);
  const d = catalog.divinity;
  const refine = refineCandidates(catalog, trial, slotName);
  const enchant = enchantCandidates(catalog, trial, slotName);
  const { plans, skipped } = cardPlans(catalog, trial);
  const parts = trial.divinity?.map((p) => p.part) ?? [];
  const probes =
    d && trial.divinity
      ? poolsOf(d, trial, parts)
          .map((pool) => rowProbes(d, trial, pool))
          .filter((p): p is NonNullable<typeof p> => !!p)
      : [];

  let done = 0;
  // Estimate; the exact count of later steps is only known once earlier ones ran.
  const total =
    refine.length +
    probes.reduce((n, p) => n + p.rows.length + 1, 0) +
    (d && trial.divinity ? parts.length * 3 : 0) +
    enchant.length +
    plans.reduce((n, p) => n + p.cards.length + p.otherHoles.length * (SCREEN_KEEP + 1), 0);
  let step = "";
  let lastSlice = performance.now(),
    lastDraw = 0,
    cancelled = false;
  const best = new Map<string, SuggestRow>();
  const failed: SuggestRow[] = [];
  const gains = () => sortRows([...best.values()].filter((r) => r.totalPct >= NO_EFFECT_PCT)) as SuggestRow[];
  const report = () => {
    const now = performance.now();
    const draw = now - lastDraw >= REDRAW_MS;
    if (draw) lastDraw = now;
    onProgress?.({ done, total: Math.max(total, done), step, rows: draw ? gains() : undefined });
  };
  /** Yields to the page between slices; true once the run was cancelled. */
  const pause = async () => {
    if (signal?.aborted) cancelled = true;
    if (cancelled) return true;
    if (performance.now() - lastSlice < SLICE_MS) return false;
    report();
    await new Promise((resolve) => setTimeout(resolve, 0));
    lastSlice = performance.now();
    if (signal?.aborted) cancelled = true;
    return cancelled;
  };
  const measure = async (options: SuggestOption[], label: string) => {
    step = label;
    const rows: SuggestRow[] = [];
    for (const o of options) {
      if (await pause()) break;
      let row: SuggestRow;
      try {
        row = { ...scoreOption(o, ref, sim(o.build)), option: o };
        const old = best.get(o.group);
        if (!old || row.totalPct > old.totalPct) best.set(o.group, row);
      } catch (e) {
        row = { option: o, totalPct: 0, split: { normal: 0, falcon: 0, other: 0 }, cap: null, error: errorText(e) };
        failed.push(row);
      }
      rows.push(row);
      done++;
    }
    return rows;
  };

  await measure(refine, "ลองรีไฟน์ +1");
  // Divinity: value of each deputy row (one probe piece per pool), then whole pieces.
  const values = new Map<number, Map<number, number>>();
  const at = (b: BuildInput) => {
    try {
      return sim(b).total;
    } catch {
      return NaN;
    }
  };
  step = "วัดค่าสเตทรอง Divinity";
  for (const p of probes) {
    if (await pause()) break;
    const empty = at(p.empty);
    done++;
    const rowValues = new Map<number, number>();
    for (const r of p.rows) {
      if (await pause()) break;
      rowValues.set(r.id, at(r.build) - empty || 0);
      done++;
    }
    values.set(p.pool, rowValues);
  }
  if (!cancelled) await measure(divinityCandidates(catalog, trial, values), "ลอง Divinity");
  if (!cancelled) await measure(enchant, "ลอง Enchant");
  // Cards: the whole pool on one hole of the piece, then its best few on the other holes.
  for (const plan of plans) {
    if (cancelled) break;
    const label = `ลองการ์ด ${slotName(plan.g.slot)}`;
    const first = await measure(holeOptions(catalog, trial, slotName, plan, plan.screenHole, plan.cards), label);
    const top = sortRows(first.filter((r) => !r.error))
      .map((r) => catalog.cards.find((c) => r.option.key.endsWith(`:${c.id}:0`)))
      .filter((c): c is Card => !!c)
      .slice(0, SCREEN_KEEP);
    for (const hole of plan.otherHoles) {
      if (cancelled) break;
      await measure(holeOptions(catalog, trial, slotName, plan, hole, top), label);
    }
  }
  const rows = gains();
  return {
    rows,
    noGain: best.size - rows.length,
    failed,
    capped: alreadyCapped(ref),
    skippedCards: skipped,
    cancelled,
  };
}

export const filterRows = (rows: SuggestRow[], category: SuggestCategory | "all") =>
  category === "all" ? rows : rows.filter((r) => r.option.category === category);
