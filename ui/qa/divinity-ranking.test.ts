import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { engineBridge } from '../src/engine-bridge';
import { projectEquipmentStats } from '../src/equipment-stats';
import { deputyCount, typeOf } from '../src/divinity';
import { scoreOption, sortRows, type RankRow } from '../src/enchant-ranking';
import {
  FLASH_PART, SPEAR_PART, comboOption, deputyOptions, flashOptions, partLabel, pieceOptions, poolsOf, rowProbes, withPiece,
} from '../src/divinity-ranking';
import type { BuildInput, Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
});
const base = () => structuredClone(c.baseline.build);
const target = { targetId: 'Phreeoni:160' }, opts = { seconds: 60, stacks: 'timeline' as const };
const sim = (b: BuildInput) => engineBridge.simulate(b, target, opts, c);
const piece = (b: BuildInput, part: number) => b.divinity!.find(p => p.part === part)!;

/** Same steps as DivinityRanking "ทุกช่อง", without the slicing. */
function rankAll(b: BuildInput) {
  const d = c.divinity!, ref = sim(b);
  const values = new Map<number, Map<number, number>>();
  for (const pool of poolsOf(d, b, [1, 2, 3, 4, 5, 6, 7, 8])) {
    const p = rowProbes(d, b, pool)!, empty = sim(p.empty).total;
    values.set(pool, new Map(p.rows.map(r => [r.id, sim(r.build).total - empty])));
  }
  const best: RankRow[] = [];
  for (let part = 1; part <= 8; part++) {
    const pool = typeOf(d, piece(b, part).typeId)!.deputyPool;
    const rows = sortRows(pieceOptions(d, b, part, values.get(pool)!).map(o => scoreOption(o, ref, sim(o.build))));
    best.push({ ...rows[0], option: { ...rows[0].option, label: `${partLabel(part)} · ${rows[0].option.label}` } });
  }
  const combo = comboOption(b, best);
  return { best: sortRows(best), combo: combo && scoreOption(combo, ref, sim(combo.build)), values };
}

describe('Divinity ranking', () => {
  it('deputy-row options keep quality/level, respect deputyCount, never duplicate a row on a piece', () => {
    const d = c.divinity!, b = base();
    for (const part of [1, 4, 8]) {
      const p = piece(b, part), n = deputyCount(d, p.typeId, p.level);
      expect(deputyOptions(d, b, part, n)).toEqual([]);
      const options = deputyOptions(d, b, part, 0);
      expect(options.length).toBeGreaterThan(30);
      expect(options.filter(o => o.current)).toHaveLength(1);
      for (const o of options) {
        const q = piece(o.build, part);
        expect(q.typeId).toBe(p.typeId);
        expect(q.level).toBe(p.level);
        expect(q.deputyIds.length).toBeLessThanOrEqual(n);
        expect(new Set(q.deputyIds).size).toBe(q.deputyIds.length);
        expect(() => projectEquipmentStats(o.build, c)).not.toThrow();
      }
    }
  });
  it('scored % equals a direct engine compare', () => {
    const d = c.divinity!, b = base(), ref = sim(b);
    const rows = sortRows(deputyOptions(d, b, 3, 0).map(o => scoreOption(o, ref, sim(o.build))));
    for (const r of rows.slice(0, 3))
      expect(r.totalPct).toBeCloseTo(engineBridge.compare(b, r.option.build, target, opts, c).totalChangePct, 9);
    expect(rows.find(r => r.option.current)!.totalPct).toBe(0);
  });
  it('Flash is offered on slots 1 and 8 only and moves combat.flash with the piece', () => {
    const d = c.divinity!, b = base();
    for (let part = 2; part < 8; part++) expect(flashOptions(d, b, part)).toEqual([]);
    // The synced preset decides which slot is lit (slot 8 on 7 Nov, slot 1 on 14 Dec).
    const lit = [SPEAR_PART, FLASH_PART].filter(part => piece(b, part).light);
    expect(lit.length).toBeGreaterThan(0);
    const ref = sim(b);
    for (const part of lit) {
      const [off] = flashOptions(d, b, part);
      expect(piece(off.build, part).light).toBe(false);
      expect(scoreOption(off, ref, sim(off.build)).totalPct).toBeLessThan(-1);
    }
    // An explicit Flash choice follows the piece.
    const explicit = { ...b, combat: { flash: false } };
    const on = withPiece(withPiece(explicit, { ...piece(b, 8), light: false }), { ...piece(b, 8), light: true });
    expect(on.combat!.flash).toBe(true);
  });
  it('whole-piece candidates: greedy best rows, owned pieces, the current piece once', () => {
    const d = c.divinity!, b = base();
    const p = rowProbes(d, b, typeOf(d, piece(b, 1).typeId)!.deputyPool)!;
    const values = new Map(p.rows.map(r => [r.id, r.id % 7]));
    const options = pieceOptions(d, b, 1, values);
    expect(options.some(o => o.key === 'best-rows')).toBe(true);
    expect(options.some(o => o.key.startsWith('owned:'))).toBe(true);
    expect(options.filter(o => o.current).length).toBeGreaterThanOrEqual(1);
    const best = piece(options.find(o => o.key === 'best-rows')!.build, 1);
    expect(best.deputyIds.length).toBe(deputyCount(d, best.typeId, best.level));
  });
  it('all 8 slots + greedy combo on Large vs Phreeoni (report)', () => {
    const { best, combo, values } = rankAll(base());
    const pool3 = [...values.get(3)!].sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([id, v]) => `${c.divinity!.deputies[3].find(r => r.id === id)!.attrs.map(([a, x]) => `${c.divinity!.attrs[a].name} +${x}`).join('/')} ${v.toExponential(2)}`);
    console.log('[divinity-ranking] top pool-3 rows:', pool3.join(' | '));
    for (const r of best) console.log(`[divinity-ranking] ${r.totalPct.toFixed(2)}% ${r.option.label} — ${r.option.detail}`);
    if (combo) console.log(`[divinity-ranking] COMBO ${combo.totalPct.toFixed(2)}% (${combo.option.pieces} ช่อง)`);
    expect(best).toHaveLength(8);
    if (combo) expect(combo.totalPct).toBeGreaterThan(0);
  });
});
