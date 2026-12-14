import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { engineBridge } from '../src/engine-bridge';
import { projectEquipmentStats } from '../src/equipment-stats';
import { NO_EFFECT_PCT } from '../src/enchant-ranking';
import {
  SCREEN_KEEP, cardHoles, cardPlans, cardPool, enchantCandidates, filterRows, holeOptions, refineCandidates, runSuggestions,
  type SuggestOutcome,
} from '../src/suggest-ranking';
import type { BuildInput, Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog, large: SuggestOutcome;
const target = { targetId: 'Phreeoni:160' }, opts = { seconds: 60, stacks: 'timeline' as const };
const sim = (b: BuildInput) => engineBridge.simulate(b, target, opts, c);
const base = () => structuredClone(c.baseline.build);
const slotName = (s: string) => s;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
  const t0 = performance.now();
  let runs = 0;
  large = await runSuggestions({ catalog: c, trial: base(), slotName, sim: b => { runs++; return sim(b); } });
  console.log(`[suggestions] whole run ${((performance.now() - t0) / 1000).toFixed(1)} s, ${runs} engine runs`);
}, 300_000);

/** Gear/Divinity pieces an option changes against the build it came from. */
const changed = (a: BuildInput, b: BuildInput) => [
  ...a.gear.filter((g, i) => JSON.stringify(g) !== JSON.stringify(b.gear[i])).map(g => g.slot),
  ...(a.divinity ?? []).filter((p, i) => JSON.stringify(p) !== JSON.stringify(b.divinity![i])).map(p => `div${p.part}`),
];

describe('suggestions', () => {
  it('refine: +1 on pieces with a table, never past the table, weapon refine follows an explicit choice', () => {
    const b = base(), options = refineCandidates(c, b, slotName);
    expect(options.length).toBe(b.gear.filter(g => c.items.find(i => i.id === g.itemId)!.refineId != null).length);
    for (const o of options) {
      const [slot] = changed(b, o.build);
      expect(o.build.gear.find(g => g.slot === slot)!.refine).toBe(b.gear.find(g => g.slot === slot)!.refine + 1);
      expect(() => projectEquipmentStats(o.build, c)).not.toThrow();
    }
    const top = base();
    top.gear = top.gear.map(g => (g.slot === 'armor' ? { ...g, refine: 15 } : g));
    expect(refineCandidates(c, top, slotName).some(o => o.key === 'refine:armor')).toBe(false);
    const explicit = { ...b, combat: { weaponRefine: 11 } };
    expect(refineCandidates(c, explicit, slotName).find(o => o.key === 'refine:weapon')!.build.combat!.weaponRefine).toBe(12);
  });
  it('cards: only what the piece can hold, one empty hole at most, never over its holes', () => {
    const b = base();
    const { plans } = cardPlans(c, b);
    expect(plans.length).toBeGreaterThan(5);
    for (const p of plans) {
      for (const card of p.cards) expect(card.slots.some(s => p.item.cardSlots.includes(s))).toBe(true);
      expect(new Set(p.cards.map(x => x.id)).size).toBe(p.cards.length);
    }
    const weapon = b.gear.find(g => g.slot === 'weapon')!, item = c.items.find(i => i.id === weapon.itemId)!;
    expect(cardHoles(item, weapon)).toEqual([0, 1, 2, 3, 4]);
    expect(cardHoles(item, { ...weapon, cards: weapon.cards.slice(0, 2) })).toEqual([0, 1, 2]);
    expect(cardHoles(item, { ...weapon, cards: [] })).toEqual([0]);
    expect(cardPool(c, item).cards.length).toBeGreaterThan(20);
    // Empty hole: screened first, the candidate fills it and the build stays valid.
    const open = { ...b, gear: b.gear.map(g => (g.slot === 'weapon' ? { ...g, cards: g.cards.slice(0, 2) } : g)) };
    const plan = cardPlans(c, open).plans.find(p => p.g.slot === 'weapon')!;
    expect(plan.screenHole).toBe(2);
    expect(plan.otherHoles).toEqual([0, 1]);
    const [fill] = holeOptions(c, open, slotName, plan, 2, plan.cards);
    expect(fill.build.gear.find(g => g.slot === 'weapon')!.cards).toHaveLength(3);
    expect(fill.label.startsWith('ว่าง → ')).toBe(true);
    expect(() => projectEquipmentStats(fill.build, c)).not.toThrow();
  });
  it('enchant candidates change one row of one piece and stay in its table', () => {
    const b = base(), options = enchantCandidates(c, b, slotName);
    expect(options.length).toBeGreaterThan(50);
    for (const o of options.filter((_, i) => i % 40 === 0)) {
      expect(changed(b, o.build)).toHaveLength(1);
      expect(() => projectEquipmentStats(o.build, c)).not.toThrow();
    }
    expect(options.every(o => !o.current)).toBe(true);
  });
  it('the list is sorted, gains only, one per group, and matches a direct engine compare', () => {
    const { rows, failed } = large;
    expect(failed).toEqual([]);
    expect(rows.length).toBeGreaterThan(0);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].totalPct).toBeGreaterThanOrEqual(rows[i].totalPct);
    expect(rows.every(r => r.totalPct >= NO_EFFECT_PCT)).toBe(true);
    expect(new Set(rows.map(r => r.option.group)).size).toBe(rows.length);
    const b = base();
    for (const r of [...rows.slice(0, 5), ...rows.slice(-2)]) {
      expect(r.totalPct).toBeCloseTo(engineBridge.compare(b, r.option.build, target, opts, c).totalChangePct, 9);
      expect(r.split.normal + r.split.falcon + r.split.other).toBeCloseTo(r.totalPct, 9);
      expect(changed(b, r.option.build)).toHaveLength(1);
      expect(() => projectEquipmentStats(r.option.build, c)).not.toThrow();
    }
  });
  it('filters by category without touching the order', () => {
    const { rows } = large;
    const parts = (['refine', 'divinity', 'enchant', 'card'] as const).map(k => filterRows(rows, k));
    expect(parts.reduce((n, p) => n + p.length, 0)).toBe(rows.length);
    expect(filterRows(rows, 'all')).toBe(rows);
    for (const p of parts) for (let i = 1; i < p.length; i++) expect(p[i - 1].totalPct).toBeGreaterThanOrEqual(p[i].totalPct);
  });
  it('card rows are labelled as a shortcut search and say where they stand', () => {
    const cards = large.rows.filter(r => r.option.category === 'card');
    expect(cards.every(r => r.option.greedy && r.option.availability)).toBe(true);
    expect(SCREEN_KEEP).toBeGreaterThan(1);
  });
  it('cancelling stops the run and keeps what was measured so far', async () => {
    const stop = new AbortController();
    let runs = 0, seen = 0;
    const out = await runSuggestions({
      catalog: c, trial: base(), slotName, signal: stop.signal,
      sim: b => {
        if (++runs === 30) stop.abort();
        return sim(b);
      },
      onProgress: p => { seen = Math.max(seen, p.done); },
    });
    expect(out.cancelled).toBe(true);
    expect(runs).toBeLessThan(40);
    expect(seen).toBeLessThanOrEqual(runs);
    expect(out.rows.every(r => r.option.category === 'refine' || r.option.category === 'divinity')).toBe(true);
  });
  it('the trial failing throws; any other failure becomes a row', async () => {
    await expect(runSuggestions({ catalog: c, trial: base(), slotName, sim: () => { throw Error('no target'); } })).rejects.toThrow('no target');
    let n = 0;
    const stop = new AbortController();
    const out = await runSuggestions({
      catalog: c, trial: base(), slotName, signal: stop.signal,
      sim: b => {
        if (++n === 2) throw Error('boom');
        if (n === 5) stop.abort();
        return sim(b);
      },
    });
    expect(out.failed).toHaveLength(1);
    expect(out.failed[0].error).toBe('boom');
  });
  it('report: top suggestions for the MVP preset', () => {
    const { rows, noGain, skippedCards, capped } = large;
    const count = (k: string) => rows.filter(r => r.option.category === k).length;
    console.log(`[suggestions] gains ${rows.length} (refine ${count('refine')} divinity ${count('divinity')} enchant ${count('enchant')} card ${count('card')}); no gain ${noGain}; effect-only cards skipped ${skippedCards}; capped ${capped.join(', ') || '-'}`);
    rows.slice(0, 15).forEach((r, i) =>
      console.log(`[suggestions] ${i + 1}. ${r.totalPct.toFixed(2)}% [${r.option.category}] ${r.option.where} — ${r.option.label} (${r.option.detail})${r.option.caution ? ` !! ${r.option.caution}` : ''} n/f/o ${r.split.normal.toFixed(2)}/${r.split.falcon.toFixed(2)}/${r.split.other.toFixed(2)}`));
  });
});
