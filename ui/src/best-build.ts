// Best Build: the highest per-hit damage on a boss (or a RED group) using only
// what the character owns: the gear it wears, its cards (on the gear + in the
// bag), its Enchant library with backup rows, and its owned Divinity pieces.
// Coordinate descent: every slot/hole/row/part is tried in turn, the best move
// is kept, and passes repeat until nothing improves. Every number is the same
// engine run as the rest of the page (engine-bridge simulate); nothing here
// computes damage or stats.
import type { BuildInput, Card, Catalog, CombatEffects, DivinityPiece, GearPick, SimResult } from "./types";
import { EFFECT_CARD_IDS, defaultCombat } from "./engine-bridge";
import { setsModelled } from "./card-sets";
import { ENCHANT_SLOTS } from "./enchant-ranking";
import { withPiece } from "./divinity-ranking";
import { PART_NAMES, rowText, typeOf, QUALITY_NAMES } from "./divinity";
import {
  backupRows,
  enchantPicks,
  lineText,
  matchEnchant,
  type OwnedEnchant,
  type OwnedInventory,
} from "./owned-inventory";

export type Metric = "normal" | "withBeasts";
export const METRIC_LABEL: Record<Metric, string> = { normal: "ธรรมดา", withBeasts: "รวมเหยี่ยว" };
export const METRIC_HINT: Record<Metric, string> = {
  normal: "ดาเมจต่อฮิตของการตีธรรมดา (รวมฮิตเสริมของเซต Faceworm Queen)",
  withBeasts: "ดาเมจทุกแหล่งใน 60 วิ (ตีธรรมดา สกิล เหยี่ยว หมาป่า) ÷ จำนวนตีธรรมดา",
};
export const BEAST_NOTE = "เหยี่ยว/หมาป่ายังไม่ปรับเทียบกับเกม (approx) คอลัมน์รวมเหยี่ยวจึงเป็นค่าประมาณ";

export interface Score {
  normal: number;
  withBeasts: number;
}
export function scoreOf(r: SimResult): Score {
  const normal = r.sources.find((s) => s.id === "normal");
  if (!normal || !normal.hits) throw Error("ไม่มีแถวตีธรรมดาในผลคำนวณ");
  // Faceworm Queen's extra hit rides on each normal arrow (owner, 14 Dec 2026): count it in the normal
  // score, or breaking the set would look free. (Its Precision share is small and counted too.)
  const faceworm = r.sources.find((s) => s.id === "set:faceworm")?.total ?? 0;
  return { normal: normal.perHit + faceworm / normal.hits, withBeasts: r.total / normal.hits };
}

/** Gear-derived combat keys: an explicit choice equal to the start gear's default follows the gear instead. */
const GEAR_KEYS: (keyof CombatEffects)[] = [
  "tender",
  "flash",
  "spear",
  "nian",
  "faceworm",
  "weaponRefine",
  "vesper",
  "vesperLevel",
  "mystic",
  "mysticLevel",
  "alien",
  "bossSet",
  "bossSetEnhance",
  "cecil",
  "seeThrough",
  "ace",
];
/**
 * The start build: what the character wears (the preset base: gear, cards,
 * Enchant, Divinity) with the trial's buffs, skills on the bar, attack rate,
 * spirit and in-combat toggles.
 */
export function startBuild(base: BuildInput, trial: BuildInput, catalog: Catalog): BuildInput {
  const start: BuildInput = {
    ...structuredClone(base),
    buffs: [...trial.buffs],
    attackRate: trial.attackRate,
    spirit: trial.spirit ? { ...trial.spirit } : base.spirit,
  };
  if (trial.combat) {
    const auto = defaultCombat(start, catalog);
    const combat: CombatEffects = { ...trial.combat };
    for (const k of GEAR_KEYS) if (combat[k] !== undefined && combat[k] === auto[k]) delete combat[k];
    start.combat = combat;
  } else delete start.combat;
  return start;
}

/** Card ids worth a hole: no star data beyond 0 and effects the engine ignores are flagged. */
export const hiddenEffect = (c: Card) =>
  !EFFECT_CARD_IDS.includes(c.id) && !setsModelled(c) && (!!c.description.trim() || c.setIds.length > 0 || !c.levels.length);

interface EnchantState {
  set: number;
  useBackup: boolean[];
}
interface State {
  build: BuildInput;
  /** slot -> owned Enchant set index (into inv.enchants) and its backup rows. */
  ench: Record<string, EnchantState>;
}

export interface Ownership {
  /** card id -> how many the character has (bag + on the start gear). */
  cards: Map<number, number>;
  /** Divinity part -> owned pieces (start piece included). */
  divinity: Map<number, DivinityPiece[]>;
}
export function ownership(catalog: Catalog, inv: OwnedInventory, start: BuildInput): Ownership {
  const cards = new Map<number, number>();
  for (const c of inv.bagCards) cards.set(c.id, (cards.get(c.id) ?? 0) + c.amount);
  for (const g of start.gear) for (const c of g.cards) if (c.id) cards.set(c.id, (cards.get(c.id) ?? 0) + 1);
  const divinity = new Map<number, DivinityPiece[]>();
  const seen = new Set<string>();
  for (const p of [...(start.divinity ?? []), ...(catalog.divinity?.owned ?? [])]) {
    const key = JSON.stringify(p);
    if (seen.has(key)) continue;
    seen.add(key);
    divinity.set(p.part, [...(divinity.get(p.part) ?? []), p]);
  }
  return { cards, divinity };
}

/** Indexes of owned sets whose lines (active or backup, per row) are exactly this piece's rows. */
export function matchingSets(inv: OwnedInventory, catalog: Catalog, g: GearPick): number[] {
  const item = catalog.items.find((i) => i.id === g.itemId);
  if (!item) return [];
  const same = (a?: { row: number; libraryId: number; propertyId: number; level: number }, b?: typeof a) =>
    (!a && !b) || (!!a && !!b && a.row === b.row && a.libraryId === b.libraryId && a.propertyId === b.propertyId && a.level === b.level);
  const out: number[] = [];
  inv.enchants.forEach((e, i) => {
    if (e.equipmentType !== item.type || !e.slots.includes(g.slot) || e.unresolved.length) return;
    const ok = [0, 1, 2].every((row) => {
      const now = g.enchants.find((x) => x.row === row && (x.propertyId || x.level));
      return same(now, e.active[row]?.pick) || (!!e.backup[row] && same(now, e.backup[row]!.pick));
    });
    if (ok) out.push(i);
  });
  return out;
}

/** Cards on a build, by id. */
const cardCounts = (b: BuildInput) => {
  const n = new Map<number, number>();
  for (const g of b.gear) for (const c of g.cards) if (c.id) n.set(c.id, (n.get(c.id) ?? 0) + 1);
  return n;
};

/**
 * Everything in the build is owned: same pieces as the start (no item swaps),
 * cards within owned amounts and allowed on the piece, each Enchant set on at
 * most one piece and only its own lines, Divinity from the owned pieces.
 * Returns the problems (empty = owned).
 */
export function ownedProblems(
  catalog: Catalog,
  inv: OwnedInventory,
  own: Ownership,
  start: BuildInput,
  b: BuildInput,
  presetSize?: string,
): string[] {
  const out: string[] = [];
  if (b.gear.length !== start.gear.length) out.push("จำนวนชิ้นอุปกรณ์ไม่เท่าชุดที่ใส่");
  for (const g of b.gear) {
    const s = start.gear.find((x) => x.slot === g.slot);
    if (!s || s.itemId !== g.itemId || s.refine !== g.refine || s.upgrade !== g.upgrade || s.extraHoles !== g.extraHoles)
      out.push(`${g.slot}: อุปกรณ์/รีไฟน์/อัปเกรดไม่ตรงของที่ใส่`);
    const item = catalog.items.find((i) => i.id === g.itemId);
    if (item && g.cards.length > item.maxHoles + g.extraHoles) out.push(`${g.slot}: การ์ดเกินรู`);
    for (const c of g.cards) {
      if (!c.id) continue;
      const card = catalog.cards.find((x) => x.id === c.id);
      if (!card || !item || !card.slots.some((s) => item.cardSlots.includes(s))) out.push(`${g.slot}: การ์ด ${c.id} ใส่ช่องนี้ไม่ได้`);
      if (c.star !== 0) out.push(`${g.slot}: การ์ด ${c.id} ★${c.star} ไม่มีข้อมูลดาว`);
    }
  }
  for (const [id, n] of cardCounts(b)) if (n > (own.cards.get(id) ?? 0)) out.push(`การ์ด ${id}: ใช้ ${n} ใบ มี ${own.cards.get(id) ?? 0}`);
  // Each piece's rows must be one owned set (active/backup per row), each set on one piece only.
  const need: { slot: string; sets: number[] }[] = [];
  for (const g of b.gear) {
    if (!g.enchants.length) continue;
    const s = start.gear.find((x) => x.slot === g.slot);
    const sets = matchingSets(inv, catalog, g);
    // A start piece whose rows are not in the library may keep them unchanged.
    if (!sets.length && s && JSON.stringify(s.enchants) === JSON.stringify(g.enchants) && !matchingSets(inv, catalog, s).length) continue;
    if (!sets.length) out.push(`${g.slot}: Enchant ไม่ตรงชุดใดในคลัง`);
    else need.push({ slot: g.slot, sets });
  }
  const taken = new Set<number>();
  const assign = (i: number): boolean => {
    if (i === need.length) return true;
    for (const s of need[i].sets) {
      if (taken.has(s)) continue;
      taken.add(s);
      if (assign(i + 1)) return true;
      taken.delete(s);
    }
    return false;
  };
  if (!assign(0)) out.push(`Enchant: ชุดในคลังไม่พอให้ ${need.map((n) => n.slot).join(", ")} ใช้คนละชุด`);
  void presetSize;
  for (const p of b.divinity ?? []) {
    const ok = (own.divinity.get(p.part) ?? []).some((o) => JSON.stringify(o) === JSON.stringify(p));
    if (!ok) out.push(`Divinity ${p.part}: ไม่มีชิ้นนี้ในคลัง`);
  }
  return out;
}

export interface Change {
  key: string;
  kind: "enchant" | "card" | "divinity";
  where: string;
  from: string;
  to: string;
}
export interface ChangeRow {
  changes: Change[];
  /** % vs the start when only this change (group) is made, per metric (group mean). */
  gain: Score;
}
export interface TargetResult {
  id: string;
  name: string;
  start: Score;
  best: Score;
}
export interface BestBuildOutcome {
  start: BuildInput;
  best: BuildInput;
  metric: Metric;
  targets: TargetResult[];
  /** Mean % over the targets, per metric. */
  gain: Score;
  rows: ChangeRow[];
  passes: number;
  runs: number;
  /** Holes kept as they are because their card has effects the engine does not count. */
  locked: string[];
  problems: string[];
  cancelled: boolean;
  notes: string[];
}
export interface BestBuildProgress {
  runs: number;
  pass: number;
  step: string;
  gainPct: number;
}
export interface BestBuildArgs {
  catalog: Catalog;
  base: BuildInput;
  trial: BuildInput;
  targets: string[];
  metric: Metric;
  presetSize?: string;
  sim: (build: BuildInput, targetId: string) => SimResult;
  slotName: (slot: string) => string;
  /** Keep cards whose effects the engine does not model (default true). */
  lockHidden?: boolean;
  maxPasses?: number;
  signal?: AbortSignal;
  onProgress?: (p: BestBuildProgress) => void;
}

const SLICE_MS = 14;
/** A move must beat the current build by more than this ratio (rounding noise). */
const EPS = 1e-6;

export async function runBestBuild(args: BestBuildArgs): Promise<BestBuildOutcome> {
  const { catalog, metric, targets, sim, slotName, signal, onProgress } = args;
  const inv = catalog.owned;
  if (!inv) throw Error("ไม่มีข้อมูลของที่ตัวละครมี (local-character.json)");
  if (!targets.length) throw Error("ยังไม่ได้เลือกเป้า");
  const lockHidden = args.lockHidden ?? true;
  const start = startBuild(args.base, args.trial, catalog);
  const own = ownership(catalog, inv, start);
  const notes: string[] = [];

  // Scores are cached per build; a build is scored on every target.
  const cache = new Map<string, Score[]>();
  let runs = 0;
  const scores = (b: BuildInput): Score[] => {
    const key = JSON.stringify([b.gear, b.divinity, b.combat]);
    let s = cache.get(key);
    if (!s) {
      s = targets.map((t) => {
        runs++;
        return scoreOf(sim(b, t));
      });
      cache.set(key, s);
    }
    return s;
  };
  const startScores = scores(start);
  // Geometric mean of the per-target ratios (14 Dec 2026, all-around): a gain on a few bosses
  // (one race, one element) cannot outweigh a steady gain on all of them. One target: the ratio itself.
  const ratio = (s: Score[], m: Metric) =>
    Math.exp(s.reduce((n, x, i) => n + Math.log(x[m] / startScores[i][m]), 0) / s.length);
  const objective = (b: BuildInput) => {
    try {
      return ratio(scores(b), metric);
    } catch {
      return -Infinity;
    }
  };

  // Start state: which owned Enchant set each piece holds.
  const ench: Record<string, EnchantState> = {};
  for (const g of start.gear) {
    if (!ENCHANT_SLOTS.includes(g.slot) || !g.enchants.length) continue;
    const m = matchEnchant(inv, catalog, g, args.presetSize);
    if (m) ench[g.slot] = { set: inv.enchants.indexOf(m.set), useBackup: m.useBackup };
    else notes.push(`${slotName(g.slot)}: Enchant ที่ใส่ไม่ตรงชุดใดในคลัง จึงไม่สลับ Enchant ชิ้นนี้`);
  }
  let state: State = { build: start, ench };
  let current = 1;
  let pass = 0,
    step = "";
  let lastSlice = performance.now(),
    cancelled = false;
  const pause = async () => {
    if (signal?.aborted) cancelled = true;
    if (cancelled) return true;
    if (performance.now() - lastSlice < SLICE_MS) return false;
    onProgress?.({ runs, pass, step, gainPct: (current - 1) * 100 });
    await new Promise((r) => setTimeout(r, 0));
    lastSlice = performance.now();
    if (signal?.aborted) cancelled = true;
    return cancelled;
  };
  /** Tries the candidates, keeps the best one that beats the current build. */
  const tryMoves = async (cands: State[]) => {
    let best: State | null = null,
      bestValue = current * (1 + EPS);
    for (const c of cands) {
      if (await pause()) return false;
      const v = objective(c.build);
      if (v > bestValue) {
        best = c;
        bestValue = v;
      }
    }
    if (best) {
      state = best;
      current = bestValue;
      return true;
    }
    return false;
  };

  const itemOf = (g: GearPick) => catalog.items.find((i) => i.id === g.itemId);
  const cardOf = (id: number) => catalog.cards.find((c) => c.id === id);
  const locked: string[] = [];
  const isLocked = (slot: string, hole: number) => {
    if (!lockHidden) return false;
    const id = start.gear.find((g) => g.slot === slot)?.cards[hole]?.id;
    const c = id ? cardOf(id) : undefined;
    return !!c && hiddenEffect(c);
  };
  for (const g of start.gear)
    g.cards.forEach((c, hole) => {
      if (isLocked(g.slot, hole)) locked.push(`${slotName(g.slot)} ช่อง ${hole + 1}: ${cardOf(c.id)?.name ?? c.id}`);
    });

  const setCards = (b: BuildInput, slot: string, cards: GearPick["cards"]): BuildInput => ({
    ...b,
    gear: b.gear.map((g) => (g.slot === slot ? { ...g, cards } : g)),
  });
  const putCard = (cards: GearPick["cards"], hole: number, id: number) => {
    const out = cards.map((c) => ({ ...c }));
    while (out.length <= hole) out.push({ id: 0, star: 0 });
    out[hole] = { id, star: 0 };
    while (out.length && !out[out.length - 1].id) out.pop();
    return out;
  };
  /** Distinct cards a piece can take (one per stat line; modelled effect cards by id). */
  const poolFor = (item: NonNullable<ReturnType<typeof itemOf>>) => {
    const seen = new Set<string>();
    const out: Card[] = [];
    for (const id of own.cards.keys()) {
      const c = cardOf(id);
      if (!c || !c.slots.some((s) => item.cardSlots.includes(s))) continue;
      const sig = EFFECT_CARD_IDS.includes(c.id) ? `id:${c.id}` : JSON.stringify(c.levels[0] ?? []);
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(c);
    }
    return out;
  };

  const cardMoves = (): State[] => {
    const out: State[] = [];
    const counts = cardCounts(state.build);
    for (const g of state.build.gear) {
      const item = itemOf(g);
      if (!item) continue;
      const cap = item.maxHoles + g.extraHoles;
      const pool = poolFor(item);
      const seenHole = new Set<string>();
      for (let hole = 0; hole < cap; hole++) {
        if (isLocked(g.slot, hole)) continue;
        const now = g.cards[hole]?.id ?? 0;
        // Holes of one piece holding the same card are interchangeable.
        const holeKey = `${now}`;
        if (seenHole.has(holeKey)) continue;
        seenHole.add(holeKey);
        const ids = [...pool.map((c) => c.id), ...(now ? [0] : [])];
        for (const id of ids) {
          if (id === now) continue;
          if (id && (counts.get(id) ?? 0) >= (own.cards.get(id) ?? 0)) continue;
          out.push({ ...state, build: setCards(state.build, g.slot, putCard(g.cards, hole, id)) });
        }
      }
    }
    return out;
  };
  /** Two pieces trade one card each (the only way to move a card that is not spare). */
  const cardSwaps = (): State[] => {
    const out: State[] = [];
    const gear = state.build.gear;
    for (let a = 0; a < gear.length; a++)
      for (let b = a + 1; b < gear.length; b++) {
        const ga = gear[a],
          gb = gear[b];
        const ia = itemOf(ga),
          ib = itemOf(gb);
        if (!ia || !ib) continue;
        const seen = new Set<string>();
        for (let ha = 0; ha < ia.maxHoles + ga.extraHoles; ha++)
          for (let hb = 0; hb < ib.maxHoles + gb.extraHoles; hb++) {
            if (isLocked(ga.slot, ha) || isLocked(gb.slot, hb)) continue;
            const x = ga.cards[ha]?.id ?? 0,
              y = gb.cards[hb]?.id ?? 0;
            if (x === y || seen.has(`${x}:${y}`)) continue;
            seen.add(`${x}:${y}`);
            const fits = (id: number, item: { cardSlots: number[] }): boolean => !id || !!cardOf(id)?.slots.some((s) => item.cardSlots.includes(s));
            if (!fits(x, ib) || !fits(y, ia)) continue;
            let next = setCards(state.build, ga.slot, putCard(ga.cards, ha, y));
            next = setCards(next, gb.slot, putCard(gb.cards, hb, x));
            out.push({ ...state, build: next });
          }
      }
    return out;
  };
  const withEnchant = (s: State, slot: string, e: EnchantState): State => ({
    build: {
      ...s.build,
      gear: s.build.gear.map((g) => (g.slot === slot ? { ...g, enchants: enchantPicks(inv.enchants[e.set], e.useBackup) } : g)),
    },
    ench: { ...s.ench, [slot]: e },
  });
  const combos = (e: OwnedEnchant) => {
    const rows = backupRows(e);
    const out: boolean[][] = [];
    for (let mask = 0; mask < 1 << rows.length; mask++)
      out.push([0, 1, 2].map((r) => rows.includes(r) && !!(mask & (1 << rows.indexOf(r)))));
    return out;
  };
  /** Every owned set (and every backup-row mix) on each piece, plus trading sets between two pieces. */
  const enchantMoves = (): State[] => {
    const out: State[] = [];
    const usedBy = new Map(Object.entries(state.ench).map(([slot, e]) => [e.set, slot]));
    for (const g of state.build.gear) {
      const now = state.ench[g.slot];
      if (!now) continue;
      const item = itemOf(g);
      inv.enchants.forEach((e, i) => {
        if (!item || e.equipmentType !== item.type || !e.slots.includes(g.slot) || e.unresolved.length) return;
        const holder = usedBy.get(i);
        for (const useBackup of combos(e)) {
          if (i === now.set && JSON.stringify(useBackup) === JSON.stringify(now.useBackup)) continue;
          if (holder === undefined || holder === g.slot) out.push(withEnchant(state, g.slot, { set: i, useBackup }));
          else {
            // The set sits on another piece: trade, if that piece can hold this one's set.
            const other = state.build.gear.find((x) => x.slot === holder)!;
            const mine = inv.enchants[now.set];
            if (!mine.slots.includes(holder) || itemOf(other)?.type !== mine.equipmentType) continue;
            out.push(withEnchant(withEnchant(state, g.slot, { set: i, useBackup }), holder, now));
          }
        }
      });
    }
    return out;
  };
  const divinityMoves = (): State[] => {
    const out: State[] = [];
    for (const p of state.build.divinity ?? [])
      for (const o of own.divinity.get(p.part) ?? [])
        if (JSON.stringify(o) !== JSON.stringify(p)) out.push({ ...state, build: withPiece(state.build, structuredClone(o)) });
    return out;
  };

  const maxPasses = args.maxPasses ?? 8;
  for (pass = 1; pass <= maxPasses && !cancelled; pass++) {
    let improved = false;
    // One slot/hole at a time would be the textbook form; trying the whole move
    // family and keeping its best is the same descent with fewer passes.
    for (const [label, moves] of [
      ["Enchant ในคลัง + เซตสำรอง", enchantMoves],
      ["Divinity ที่มี", divinityMoves],
      ["การ์ดที่มี", cardMoves],
      ["สลับการ์ดระหว่างชิ้น", cardSwaps],
    ] as const) {
      step = label;
      // Repeat a family while it still improves (greedy), then move on.
      while (!cancelled && (await tryMoves(moves()))) improved = true;
    }
    if (!improved) break;
  }
  const best = state.build;

  // Changes: per piece / part, merged where a change alone would use something the other one frees.
  const changes: Change[] = [];
  const cardNames = (g?: GearPick) => (g?.cards.filter((c) => c.id).map((c) => cardOf(c.id)?.name ?? c.id).join(", ") || "ว่าง");
  for (const g of best.gear) {
    const s = start.gear.find((x) => x.slot === g.slot)!;
    const item = itemOf(g);
    const where = `${slotName(g.slot)} · ${item?.name ?? g.itemId}`;
    const sortIds = (x: GearPick) => x.cards.map((c) => c.id).filter(Boolean).sort().join();
    if (sortIds(s) !== sortIds(g)) changes.push({ key: `card:${g.slot}`, kind: "card", where: `${where} · การ์ด`, from: cardNames(s), to: cardNames(g) });
    if (JSON.stringify(s.enchants) !== JSON.stringify(g.enchants)) {
      const a = matchEnchant(inv, catalog, s, args.presetSize),
        b = state.ench[g.slot];
      const text = (e: OwnedEnchant, useBackup: boolean[]) =>
        [0, 1, 2].map((r) => `${r + 1}) ${lineText(useBackup[r] && e.backup[r] ? e.backup[r] : e.active[r])}${useBackup[r] ? " (สำรอง)" : ""}`).join(" · ");
      changes.push({
        key: `enchant:${g.slot}`,
        kind: "enchant",
        where: `${where} · Enchant${b && a && inv.enchants[b.set] !== a.set ? ` (ชุด …${inv.enchants[b.set].key})` : ""}`,
        from: a ? text(a.set, a.useBackup) : "—",
        to: b ? text(inv.enchants[b.set], b.useBackup) : "—",
      });
    }
  }
  const d = catalog.divinity;
  for (const p of best.divinity ?? []) {
    const s = start.divinity?.find((x) => x.part === p.part);
    if (!s || JSON.stringify(s) === JSON.stringify(p)) continue;
    const text = (x: DivinityPiece) => {
      const t = d && typeOf(d, x.typeId);
      const rows = d && t ? rowText(d, x.deputyIds.flatMap((id) => (d.deputies[t.deputyPool] ?? []).find((r) => r.id === id)?.attrs ?? [])) : "";
      return `${t?.name ?? x.typeId} ${QUALITY_NAMES[t?.quality ?? 0] ?? ""} Lv.${x.level}${x.light ? " · Flash" : ""}${rows ? ` · ${rows}` : ""}`;
    };
    changes.push({ key: `div:${p.part}`, kind: "divinity", where: `Divinity ${p.part}. ${PART_NAMES[p.part] ?? ""}`, from: text(s), to: text(p) });
  }
  /** Start with these changes applied (taken from the best build). */
  const apply = (keys: Set<string>): BuildInput => {
    let b = structuredClone(start);
    for (const k of keys) {
      const [kind, slot] = k.split(":");
      if (kind === "div") {
        const p = best.divinity!.find((x) => x.part === +slot)!;
        b = withPiece(b, structuredClone(p));
      } else {
        const from = best.gear.find((g) => g.slot === slot)!;
        b = {
          ...b,
          gear: b.gear.map((g) =>
            g.slot === slot ? { ...g, ...(kind === "card" ? { cards: structuredClone(from.cards) } : { enchants: structuredClone(from.enchants) }) } : g,
          ),
        };
      }
    }
    return b;
  };
  // Union changes until each group alone is owned (e.g. two pieces trading a card).
  let groups = changes.map((c) => [c.key]);
  for (let guard = 0; guard < changes.length; guard++) {
    const bad = groups.findIndex((g) => ownedProblems(catalog, inv, own, start, apply(new Set(g)), args.presetSize).length);
    if (bad < 0) break;
    const other = groups.findIndex((_, i) => i !== bad);
    if (other < 0) break;
    // Merge with the group that changes the most related things: the same kind first.
    const kind = groups[bad][0].split(":")[0];
    const partner = groups.findIndex((g, i) => i !== bad && g.some((k) => k.startsWith(kind)));
    const j = partner >= 0 ? partner : other;
    groups[bad] = [...groups[bad], ...groups[j]];
    groups = groups.filter((_, i) => i !== j);
  }
  const rows: ChangeRow[] = [];
  for (const g of groups) {
    if (await pause()) break;
    let gain: Score = { normal: NaN, withBeasts: NaN };
    try {
      const s = scores(apply(new Set(g)));
      gain = { normal: (ratio(s, "normal") - 1) * 100, withBeasts: (ratio(s, "withBeasts") - 1) * 100 };
    } catch {}
    rows.push({ changes: g.map((k) => changes.find((c) => c.key === k)!), gain });
  }
  rows.sort((a, b) => (b.gain[metric] || 0) - (a.gain[metric] || 0));

  let bestScores: Score[];
  try {
    bestScores = scores(best);
  } catch {
    bestScores = startScores;
  }
  const name = (id: string) => catalog.targets.find((t) => t.id === id)?.name ?? id;
  return {
    start,
    best,
    metric,
    targets: targets.map((id, i) => ({ id, name: name(id), start: startScores[i], best: bestScores[i] })),
    gain: { normal: (ratio(bestScores, "normal") - 1) * 100, withBeasts: (ratio(bestScores, "withBeasts") - 1) * 100 },
    rows,
    passes: pass,
    runs,
    locked,
    problems: ownedProblems(catalog, inv, own, start, best, args.presetSize),
    cancelled,
    notes,
  };
}
