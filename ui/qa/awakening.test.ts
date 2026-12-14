// 14 Dec 2026: Upgrade / Refine Awakening (client data_adventure_resonate). In game the owner
// swapped Small's right Cat Bell (+11, Upgrade 76) for Authority Silver Ring: refine, upgrade and
// Enchant stay with the position, Orc Disaster II [Night] fell out (the ring has one hole), and
// DEX read 17,836 -> 12,175. Without Awakening the web predicted 14,408.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { engineBridge } from '../src/engine-bridge';
import { catalogForPreset } from '../src/presets';
import { activeProjection, equipAwakening, percentSums, projectEquipmentStats } from '../src/equipment-stats';
import type { BuildInput, Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
});
const small = () => {
  const snap = c.presets!.find(p => p.id === 'Small')!;
  return { cat: catalogForPreset(c, snap), build: structuredClone(snap.baseline.build) as BuildInput };
};
const RING = 3101109, CAT_BELL = 3101484;

describe('Upgrade / Refine Awakening', () => {
  it('derives the owner\'s tiers from the 8 positions: Upgrade XI +105%, Refine VI +60%', () => {
    for (const p of c.presets!) expect(equipAwakening(p.baseline.build.gear, c)).toEqual({ upgrade: 105, refine: 60 });
  });

  it('Cat Bell -> Authority Silver Ring lands within 1.5% of the in-game DEX', () => {
    const { cat, build } = small();
    const g = build.gear.find(x => x.itemId === CAT_BELL && x.upgrade === 76)!;
    g.itemId = RING;
    g.cards = g.cards.filter(k => k.id !== 10106096); // Orc Disaster II [Night] has no hole on the ring
    const dex = projectEquipmentStats(build, cat).panel.DEX!;
    expect(Math.abs(dex / 12175 - 1)).toBeLessThan(0.015);
  });

  it('dropping one armor piece below the threshold lowers the tier for every piece', () => {
    const { cat, build } = small();
    const armor = build.gear.find(x => x.slot === 'armor')!;
    armor.upgrade = 125; // X needs armor 120, XI needs 130
    expect(equipAwakening(build.gear, cat).upgrade).toBe(100);
    const r = projectEquipmentStats(build, cat);
    expect(r.unsupported.some(w => w.includes('ปลุกพลัง Upgrade +105% → +100%'))).toBe(true);
    // The other 7 pieces lose 5% of their Upgrade DEX too, not only the armor's own rows.
    const base = small();
    const armorOnly = structuredClone(base.build);
    armorOnly.gear.find(x => x.slot === 'armor')!.upgrade = 125;
    const noAwaken = { ...base.cat, awakening: undefined };
    const drop = (cat: Catalog) => base.build.baseStats!.DEX - projectEquipmentStats(armorOnly, cat).panel.DEX!;
    expect(drop(cat)).toBeGreaterThan(drop(noAwaken));
  });

  it('refine +10 on one piece drops Refine Awakening to +50%', () => {
    const { cat, build } = small();
    build.gear.find(x => x.slot === 'shoes')!.refine = 10;
    expect(equipAwakening(build.gear, cat).refine).toBe(50);
  });

  it('unchanged gear stays exact', () => {
    const { cat, build } = small();
    const r = projectEquipmentStats(build, cat);
    expect(r.verified).toBe('exact');
    expect(r.panel.DEX).toBe(build.baseStats!.DEX);
  });
});

// Owner, 14 Dec: STR gives no P.ATK (DEX is Wind Hawk's main stat); assume 1 LUK = 1 P.ATK
// before the P.ATK% multiplier.
describe('LUK -> P.ATK', () => {
  it('adds 1 P.ATK per LUK before the multiplier and moves the synced Luck panel', () => {
    const { cat, build } = small();
    const g = build.gear.find(x => x.itemId === CAT_BELL && x.upgrade === 76)!;
    g.itemId = RING;
    g.cards = g.cards.filter(k => k.id !== 10106096);
    const lukRing = { ...cat, items: cat.items.map(i => i.id === RING ? { ...i, base: [...i.base, { id: 6, value: 100 }] } : i) };
    const plain = projectEquipmentStats(build, cat), luk = projectEquipmentStats(build, lukRing);
    expect(luk.panel.DEX).toBe(plain.panel.DEX);
    expect(luk.panel.Luck).toBe(plain.panel.Luck! + 100);
    expect(luk.panel.LUK).toBeUndefined();
    expect(luk.panel['P.ATK']! - plain.panel['P.ATK']!).toBeCloseTo(100 * luk.atkBucket!, -1);
    expect(luk.unsupported.some(w => w.includes('1 LUK = 1 P.ATK'))).toBe(true);
  });

  it('STR adds no P.ATK', () => {
    const { cat, build } = small();
    const g = build.gear.find(x => x.itemId === CAT_BELL && x.upgrade === 76)!;
    g.itemId = RING;
    g.cards = g.cards.filter(k => k.id !== 10106096);
    const strRing = { ...cat, items: cat.items.map(i => i.id === RING ? { ...i, base: [...i.base, { id: 1, value: 100 }] } : i) };
    expect(projectEquipmentStats(build, strRing).panel['P.ATK']).toBe(projectEquipmentStats(build, cat).panel['P.ATK']);
  });
});

// Owner, 14 Dec: after a later sync the swap page should keep using today's in-game
// measurement (newest of the same size) + the item Increase% difference, not the 14 Oct anchor.
describe('multipliers after a later sync', () => {
  const resynced = () => {
    const s = small();
    s.cat = { ...s.cat, baseline: { ...s.cat.baseline, captured: '2026-12-20T00:00:00+00:00', build: s.build } };
    return s;
  };
  it('each measured baseline\'s stored item Increase% matches the web\'s own totals', () => {
    for (const p of c.presets!) {
      const row = c.measurements!.find(r => r.baselineTimestampUtc === p.baseline.captured)!;
      const now = percentSums(p.baseline.build, catalogForPreset(c, p));
      expect(now.dex).toBeCloseTo(row.itemPercent!.dex, 6);
      expect(now.atk).toBeCloseTo(row.itemPercent!.atk, 6);
    }
  });

  it('same gear, new sync time: uses the 14 Dec Small measurement as is', () => {
    const { cat } = resynced();
    const row = c.measurements!.find(r => r.size === 'Small' && r.itemPercent)!;
    const p = activeProjection(cat)!;
    expect(p.dexBucket).toBeCloseTo(row.dexBucket, 9);
    expect(p.atkBucket).toBeCloseTo(row.atkBucket, 9);
    expect(p.source).toContain('2026-12-14');
    expect(p.source).toContain('ผลต่าง Increase%');
  });

  it('new sync with the ring instead of Cat Bell: DEX bucket drops by the lost Increase DEX%', () => {
    const { cat, build } = resynced();
    const g = build.gear.find(x => x.itemId === CAT_BELL && x.upgrade === 76)!;
    g.itemId = RING;
    g.cards = g.cards.filter(k => k.id !== 10106096);
    const row = c.measurements!.find(r => r.size === 'Small' && r.itemPercent)!;
    const p = activeProjection(cat)!;
    expect(p.dexBucket).toBeCloseTo(row.dexBucket + (percentSums(build, cat).dex - row.itemPercent!.dex) / 100, 9);
    expect(row.dexBucket - p.dexBucket).toBeGreaterThan(0.5); // Cat Bell +11: 35.2% x Refine Awakening 1.6
  });

  it('no measurements: falls back to the catalog anchor', () => {
    const { cat } = resynced();
    expect(activeProjection({ ...cat, measurements: undefined })).toBe(cat.projection);
  });
});
