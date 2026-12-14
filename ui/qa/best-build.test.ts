import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { engineBridge } from '../src/engine-bridge';
import { projectEquipmentStats } from '../src/equipment-stats';
import {
  matchingSets, ownedProblems, ownership, runBestBuild, scoreOf, startBuild, type BestBuildOutcome,
} from '../src/best-build';
import { redGroupsFor } from '../src/BestBuild';
import type { BuildInput, Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog, out: BestBuildOutcome;
const opts = { seconds: 60, stacks: 'timeline' as const };
const sim = (b: BuildInput, t: string) => engineBridge.simulate(b, { targetId: t }, opts, c);
const base = () => structuredClone(c.baseline.build);
const cardCount = (b: BuildInput) => {
  const n = new Map<number, number>();
  for (const g of b.gear) for (const x of g.cards) if (x.id) n.set(x.id, (n.get(x.id) ?? 0) + 1);
  return n;
};
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
  const trial = { ...base(), buffs: ['trueSight'] };
  out = await runBestBuild({ catalog: c, base: base(), trial, targets: ['Phreeoni:160'], metric: 'normal', presetSize: 'Large', sim, slotName: s => s });
}, 300_000);

describe('Best Build (owned items only)', () => {
  it('the current build is scored exactly as the page scores it (no change to its result)', () => {
    const b = base();
    const start = startBuild(b, b, c);
    expect(start.gear).toEqual(b.gear);
    expect(start.divinity).toEqual(b.divinity);
    const x = sim(b, 'Phreeoni:160'), y = sim(start, 'Phreeoni:160');
    expect(y.total).toBe(x.total);
    const withTs = { ...b, buffs: ['trueSight'] };
    expect(out.targets[0].start).toEqual(scoreOf(sim(withTs, 'Phreeoni:160')));
    // Buffs, attack rate and spirit come from the trial; gear always from the base (what is worn).
    const trial = { ...base(), buffs: ['improve'], attackRate: 5, gear: base().gear.map(g => ({ ...g, refine: g.refine + 1 })) };
    const s = startBuild(b, trial, c);
    expect(s.buffs).toEqual(['improve']);
    expect(s.attackRate).toBe(5);
    expect(s.gear).toEqual(b.gear);
  });
  it('an explicit in-combat toggle equal to the gear default follows the gear; a different one is kept', () => {
    const b = base();
    const s = startBuild(b, { ...b, combat: { tender: true, faceworm: false, eternalChaos: false } }, c);
    expect(s.combat).toEqual({ faceworm: false, eternalChaos: false });
  });
  it('finds a better build and every piece of it is owned', () => {
    expect(out.cancelled).toBe(false);
    expect(out.gain.normal).toBeGreaterThan(0);
    expect(out.targets[0].best.normal).toBeGreaterThan(out.targets[0].start.normal);
    expect(out.problems).toEqual([]);
    const inv = c.owned!, own = ownership(c, inv, out.start);
    expect(ownedProblems(c, inv, own, out.start, out.best, 'Large')).toEqual([]);
    // Same pieces, refine and upgrade as worn.
    expect(out.best.gear.map(g => [g.slot, g.itemId, g.refine, g.upgrade, g.extraHoles]))
      .toEqual(out.start.gear.map(g => [g.slot, g.itemId, g.refine, g.upgrade, g.extraHoles]));
    // Cards: never more than owned (bag + on the gear), always allowed on the piece.
    const owned = new Map<number, number>();
    for (const x of inv.bagCards) owned.set(x.id, x.amount);
    for (const [id, n] of cardCount(out.start)) owned.set(id, (owned.get(id) ?? 0) + n);
    for (const [id, n] of cardCount(out.best)) expect(n, `card ${id}`).toBeLessThanOrEqual(owned.get(id) ?? 0);
    for (const g of out.best.gear) {
      const item = c.items.find(i => i.id === g.itemId)!;
      for (const x of g.cards.filter(x => x.id)) expect(c.cards.find(k => k.id === x.id)!.slots.some(s => item.cardSlots.includes(s))).toBe(true);
    }
    // Enchant: each piece's rows are one owned set (active/backup rows), each set on one piece.
    const used = out.best.gear.filter(g => g.enchants.length).map(g => matchingSets(inv, c, g));
    expect(used.every(s => s.length > 0)).toBe(true);
    // Divinity: owned pieces only.
    for (const p of out.best.divinity!)
      expect([...c.divinity!.owned, ...out.start.divinity!].some(o => JSON.stringify(o) === JSON.stringify(p))).toBe(true);
    expect(() => projectEquipmentStats(out.best, c)).not.toThrow();
    // Buffs stay as ticked.
    expect(out.best.buffs).toEqual(['trueSight']);
  });
  it('lists the changes with both columns; the best is measured again and matches', () => {
    expect(out.rows.length).toBeGreaterThan(0);
    for (const r of out.rows) {
      expect(r.changes.length).toBeGreaterThan(0);
      expect(Number.isFinite(r.gain.normal) && Number.isFinite(r.gain.withBeasts)).toBe(true);
      for (const ch of r.changes) expect(ch.from).not.toBe(ch.to);
    }
    const again = scoreOf(sim(out.best, 'Phreeoni:160'));
    expect(again).toEqual(out.targets[0].best);
    expect(out.gain.normal).toBeCloseTo((again.normal / out.targets[0].start.normal - 1) * 100, 10);
    // Default order: the normal-hit column.
    const g = out.rows.map(r => r.gain.normal);
    expect(g).toEqual([...g].sort((a, b) => b - a));
  });
  it('cards with effects the engine does not count stay in their holes by default', () => {
    expect(out.locked.length).toBeGreaterThan(0);
    for (const g of out.start.gear)
      g.cards.forEach((x, hole) => {
        const card = c.cards.find(k => k.id === x.id);
        const hidden = card && !['10101197', '10106128', '10105089', '10101168', '10104049', '10106105', '10101099'].includes(String(card.id))
          && (!!card.description.trim() || card.setIds.length > 0 || !card.levels.length);
        if (hidden) expect(out.best.gear.find(b => b.slot === g.slot)!.cards[hole]?.id).toBe(x.id);
      });
  });
  it('rejects things the character does not have', () => {
    const inv = c.owned!, start = out.start, own = ownership(c, inv, start);
    const notOwned = c.cards.find(k => k.slots.includes(0) && !own.cards.has(k.id) && k.levels[0]?.length)!;
    const a = structuredClone(start);
    a.gear.find(g => g.slot === 'weapon')!.cards[0] = { id: notOwned.id, star: 0 };
    expect(ownedProblems(c, inv, own, start, a, 'Large').join()).toContain(`การ์ด ${notOwned.id}`);
    // A city/row that is not in the library.
    const b = structuredClone(start);
    const w = b.gear.find(g => g.slot === 'weapon')!;
    w.enchants = w.enchants.map(e => (e.row === 1 ? { ...e, level: e.level - 1 } : e));
    expect(ownedProblems(c, inv, own, start, b, 'Large').join()).toContain('weapon: Enchant');
    // One set on two pieces.
    const d = structuredClone(start);
    d.gear.find(g => g.slot === 'acc2')!.enchants = structuredClone(d.gear.find(g => g.slot === 'acc1')!.enchants);
    expect(ownedProblems(c, inv, own, start, d, 'Large').join()).toContain('ใช้คนละชุด');
    // Another item, or refine it does not have.
    const e = structuredClone(start);
    e.gear.find(g => g.slot === 'armor')!.refine += 1;
    expect(ownedProblems(c, inv, own, start, e, 'Large').length).toBeGreaterThan(0);
    // A Divinity piece that is not owned.
    const f = structuredClone(start);
    f.divinity![0] = { ...f.divinity![0], level: f.divinity![0].level + 1, deputyIds: [] };
    expect(ownedProblems(c, inv, own, start, f, 'Large').join()).toContain('Divinity');
  });
  it('RED groups: 3.671 for the Large preset holds Phreeoni Lv.160 and only Large targets', () => {
    const groups = redGroupsFor(c, 'Large');
    const g = groups.find(x => x.red === '3.671')!;
    expect(g.ids).toContain('Phreeoni:160');
    expect(g.ids.every(id => c.targets.find(t => t.id === id)!.size === 'Large')).toBe(true);
    expect(c.targets.find(t => t.id === 'Phreeoni:160')!.red).toBeCloseTo(3.671, 3);
  });
});
