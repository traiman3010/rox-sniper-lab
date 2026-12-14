import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { engineBridge } from '../src/engine-bridge';
import { enchantTier, projectEquipmentStats } from '../src/equipment-stats';
import { ENCHANT_CITY_ORDER, ENCHANT_CITY_TIERS, byCityOrder, allowedCities, alreadyCapped, pieceOptions, scoreOption, setOptions, sortRows } from '../src/enchant-ranking';
import { enchantCandidates } from '../src/suggest-ranking';
import type { BuildInput, Catalog, SimResult } from '../src/types';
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

describe('enchant ranking', () => {
  it('offers only options the projection accepts: own enchant group, level inside the table', () => {
    const b = base();
    for (const slot of ['weapon', 'armor', 'acc1']) {
      const item = c.items.find(i => i.id === b.gear.find(g => g.slot === slot)!.itemId)!;
      for (const row of [0, 1, 2, 'all'] as const) {
        const options = pieceOptions(c, b, slot, row);
        // Rows in different cities share few stats, so "all" can be short (at least the current row).
        expect(options.length).toBeGreaterThan(row === 'all' ? 0 : 5);
        expect(options.filter(o => o.current).length).toBe(1);
        for (const o of options) {
          for (const e of o.build.gear.find(g => g.slot === slot)!.enchants)
            expect(c.libraries.find(l => l.id === e.libraryId)!.group).toBe(item.enchantGroup);
          expect(() => projectEquipmentStats(o.build, c)).not.toThrow();
        }
      }
    }
  });
  it('ranked DPM equals a direct engine compare, and the source split adds up', () => {
    const b = base(), ref = sim(b);
    const options = pieceOptions(c, b, 'acc2', 0);
    const rows = sortRows(options.map(o => scoreOption(o, ref, sim(o.build))));
    expect(rows[0].totalPct).toBeGreaterThanOrEqual(rows[rows.length - 1].totalPct);
    for (const r of rows.slice(0, 3)) {
      const direct = engineBridge.compare(b, r.option.build, target, opts, c).totalChangePct;
      expect(r.totalPct).toBeCloseTo(direct, 9);
      expect(r.split.normal + r.split.falcon + r.split.other).toBeCloseTo(r.totalPct, 9);
    }
    expect(rows.find(r => r.option.current)!.totalPct).toBe(0);
    // A Crit DMG row (current) must beat an unrelated stat like VIT on this row.
    const vit = rows.find(r => r.option.label === 'VIT');
    if (vit) expect(vit.totalPct).toBeLessThan(0);
  });
  it('whole-set mode applies one stat to every eligible slot at once, keeping levels and awakening', () => {
    const b = base();
    const options = setOptions(c, b, 'all');
    const dex = options.find(o => o.propertyId === 5)!, neutral = options.find(o => o.propertyId === 146)!;
    expect(dex && neutral).toBeTruthy();
    expect(dex.pieces).toBeGreaterThan(1);
    expect(dex.detail).toContain('ชิ้น');
    let changed = 0;
    for (const g of dex.build.gear) {
      const before = b.gear.find(x => x.slot === g.slot)!;
      if (JSON.stringify(before) === JSON.stringify(g)) continue;
      changed++;
      // A row whose allowed cities lack the stat keeps its pick (the city rule).
      for (const e of g.enchants) if (e.propertyId !== 5) expect(before.enchants.find(x => x.row === e.row)).toEqual(e);
      // Same levels as before (or 15 on empty rows): awakening tier stays unless rows were empty.
      for (const e of before.enchants) expect(g.enchants.find(x => x.row === e.row)!.level).toBeLessThanOrEqual(Math.max(e.level, 15));
    }
    // A piece already on the stat counts as eligible without changing.
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThanOrEqual(dex.pieces);
    expect(enchantTier(dex.build.gear, c)).toBe(enchantTier(b.gear, c));
    const ref = sim(b);
    const d = scoreOption(dex, ref, sim(dex.build)), n = scoreOption(neutral, ref, sim(neutral.build));
    expect(Number.isFinite(d.totalPct) && Number.isFinite(n.totalPct)).toBe(true);
    expect(d.totalPct).not.toBeCloseTo(n.totalPct, 3);
  });
  describe('city rule', () => {
    const LOW = ['Prontera', 'Morroc', 'Einbroch', 'Izlude', 'Alberta', 'Payon', 'Geffen'];
    const HIGH = ENCHANT_CITY_ORDER.slice(LOW.length) as readonly string[];
    /** Base build with this slot's rows set to these cities (null = empty row). */
    const withCities = (cities: (string | null)[], slot = 'armor') => {
      const b = base(), g = b.gear.find(x => x.slot === slot)!;
      const group = c.items.find(i => i.id === g.itemId)!.enchantGroup;
      g.enchants = cities.flatMap((city, row) => {
        if (!city) return [];
        const lib = c.libraries.find(l => l.city === city && l.group === group)!;
        return [{ row, libraryId: lib.id, propertyId: lib.slots[row].attrs[0].propertyId, level: 15 }];
      });
      return b;
    };
    /** Cities the row's non-current options pick from. */
    const offered = (b: BuildInput, slot: string, row: 0 | 1 | 2) => new Set(pieceOptions(c, b, slot, row).filter(o => !o.current).map(o => {
      const e = o.build.gear.find(g => g.slot === slot)!.enchants.find(x => x.row === row)!;
      return c.libraries.find(l => l.id === e.libraryId)!.city;
    }));
    it('the order constant covers every catalog city once, in the owner order (8 Nov)', () => {
      expect([...ENCHANT_CITY_ORDER].sort()).toEqual([...new Set(c.libraries.map(l => l.city))].sort());
      expect(ENCHANT_CITY_TIERS.map(t => t.join('/'))).toEqual(
        ['Prontera', 'Morroc/Einbroch', 'Izlude/Alberta', 'Payon', 'Geffen', 'Glast Heim', 'Comodo', 'Umbala', 'Juno', 'Rachel', 'Veins']);
      const group = c.items.find(i => i.id === base().gear.find(g => g.slot === 'armor')!.itemId)!.enchantGroup;
      const shown = [...new Set(c.libraries.filter(l => l.group === group).sort(byCityOrder).map(l => l.city))];
      expect(shown).toEqual(ENCHANT_CITY_ORDER.filter(x => shown.includes(x)));
    });
    it('a row past Geffen stays in its own city', () => {
      for (const city of HIGH) {
        const b = withCities([city, city, city]);
        expect(allowedCities(c, b.gear.find(g => g.slot === 'armor')!, 0)).toEqual([city]);
        expect([...offered(b, 'armor', 0)]).toEqual([city]);
      }
    });
    it('a row at Geffen or below, or empty, gets Prontera to Geffen and never Glast Heim or later', () => {
      for (const city of [...LOW, null]) {
        const b = withCities([city, city, city]);
        expect([...allowedCities(c, b.gear.find(g => g.slot === 'armor')!, 0)]).toEqual(LOW);
        const cities = offered(b, 'armor', 0);
        expect(cities.size).toBeGreaterThan(0);
        for (const x of cities) expect(LOW).toContain(x);
      }
    });
    it('a Prontera row really can move to the other cities up to Geffen', () => {
      const cities = new Set(['weapon', 'armor', 'cloak', 'shoes', 'acc1', 'acc2'].flatMap(slot => {
        const b = withCities(['Prontera', 'Prontera', 'Prontera'], slot);
        return ([0, 1, 2] as const).flatMap(row => [...offered(b, slot, row)]);
      }));
      for (const city of ['Izlude', 'Alberta', 'Geffen']) expect(cities.has(city)).toBe(true);
      expect(['Morroc', 'Einbroch', 'Payon'].some(city => cities.has(city))).toBe(true);
      for (const city of HIGH) expect(cities.has(city)).toBe(false);
    });
    it('each row follows its own city, shows it, and keeps the row level', () => {
      const b = withCities(['Comodo', 'Prontera', null]);
      b.gear.find(g => g.slot === 'armor')!.enchants[0].level = 13;
      expect([...offered(b, 'armor', 0)]).toEqual(['Comodo']);
      for (const x of offered(b, 'armor', 1)) expect(LOW).toContain(x);
      for (const x of offered(b, 'armor', 2)) expect(LOW).toContain(x);
      for (const o of pieceOptions(c, b, 'armor', 0).filter(o => !o.current)) {
        expect(o.detail).toContain('Comodo');
        expect(o.build.gear.find(g => g.slot === 'armor')!.enchants.find(e => e.row === 0)!.level).toBe(13);
      }
    });
    it('all-rows, whole-set and suggestion options keep to the rule row by row', () => {
      const b = base(); // Baseline mixes Comodo/Glast Heim, Geffen and Izlude rows.
      const options = [
        ...['weapon', 'acc2'].flatMap(slot => pieceOptions(c, b, slot, 'all')),
        ...setOptions(c, b, 0),
        ...setOptions(c, b, 'all'),
        ...enchantCandidates(c, b, s => s),
      ];
      expect(options.length).toBeGreaterThan(50);
      for (const o of options) for (const g of o.build.gear) {
        const from = b.gear.find(x => x.slot === g.slot)!;
        for (const e of g.enchants) {
          if (JSON.stringify(from.enchants.find(x => x.row === e.row)) === JSON.stringify(e)) continue;
          expect(allowedCities(c, from, e.row)).toContain(c.libraries.find(l => l.id === e.libraryId)!.city);
        }
      }
    });
  });
  it('flags the per-hit cap only when a real source has capped hits that did not shrink', () => {
    const row = (id: string, total: number, share: number, cappedShare: number) =>
      ({ id, label: id, perHit: 1, critical: true, hits: 1, total, share, verified: 'approx', formula: '', cappedShare });
    const r = (rows: ReturnType<typeof row>[]): SimResult => ({ total: rows.reduce((n, x) => n + x.total, 0), dps: 0, sources: rows, warnings: [] });
    const option = pieceOptions(c, base(), 'acc1', 0)[0];
    const ref = r([row('normal', 60, 0.6, 0), row('bird:falconry', 40, 0.4, 0.5)]);
    const capped = scoreOption(option, ref, r([row('normal', 66, 0.62, 0), row('bird:falconry', 40, 0.38, 0.6)]));
    expect(capped.cap?.label).toBe('นก');
    expect(capped.split.normal).toBeCloseTo(6);
    expect(capped.split.falcon).toBeCloseTo(0);
    const clean = scoreOption(option, ref, r([row('normal', 66, 0.62, 0), row('bird:falconry', 44, 0.38, 0.2)]));
    expect(clean.cap).toBeNull();
    // Fully capped before and after: same for every option, so no per-option badge.
    const full = r([row('normal', 60, 0.6, 0), row('shadow:1', 40, 0.4, 1)]);
    expect(scoreOption(option, full, r([row('normal', 66, 0.62, 0), row('shadow:1', 40, 0.38, 1)])).cap).toBeNull();
    expect(alreadyCapped(full)).toEqual(['shadow:1']);
  });
  it('one row ranks inside the UI budget per option', () => {
    const b = base(), options = pieceOptions(c, b, 'armor', 1);
    const t0 = performance.now();
    const ref = sim(b);
    for (const o of options) scoreOption(o, ref, sim(o.build));
    const each = (performance.now() - t0) / (options.length + 1);
    console.log(`ranking: ${options.length} options, ${each.toFixed(1)} ms each`);
    expect(each).toBeLessThan(250);
  });
});
