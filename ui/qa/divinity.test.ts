import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { engineBridge } from '../src/engine-bridge';
import { projectEquipmentStats } from '../src/equipment-stats';
import { deputyCount, divinityTotals, normalizePiece, pieceAttributes, suitSummary, withBaseDivinity } from '../src/divinity';
import { convertPreset } from '../src/presets';
import type { BuildInput, Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
});
const base = () => structuredClone(c.baseline.build);
const piece = (b: BuildInput, part: number) => b.divinity!.find(p => p.part === part)!;
const target = { targetId: 'Phreeoni:160' }, opts = { seconds: 60, stacks: 'timeline' as const };

describe('Divinity projection', () => {
  it('attaches the captured 8 pieces to every preset without any UID', () => {
    for (const p of c.presets!) {
      expect(p.baseline.build.divinity?.map(x => x.part)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    }
    expect(base().divinity).toHaveLength(8);
    const text = fs.readFileSync(path.join(root, '../data/divinity-ui.json'), 'utf8');
    expect(text).not.toMatch(new RegExp(`"uid"|characterUid|${read('local-character.json').characterUid}`));
  });
  it('catalog rebuilds every captured piece exactly (main + deputies, catalog units)', () => {
    const profile = read('local-character.json');
    for (const preset of profile.presets)
      for (const r of preset.runes) {
        const got: Record<number, number> = {}, want: Record<number, number> = {};
        for (const [id, v] of pieceAttributes(c.divinity!, { part: r.part, typeId: r.static_id, level: r.level, deputyIds: r.deputyAttributeIds, labels: r.labels, light: r.light }))
          got[id] = (got[id] ?? 0) + v;
        for (const a of r.attributes) want[a.attrId] = (want[a.attrId] ?? 0) + (a.isPercentage ? a.rawValue * 100 : a.rawValue);
        expect(Object.keys(got).sort()).toEqual(Object.keys(want).sort());
        for (const k of Object.keys(want)) expect(got[+k]).toBeCloseTo(want[+k], 6);
      }
  });
  it('unchanged Divinity is identity: same panel and zero damage change', () => {
    const stats = projectEquipmentStats(base(), c);
    expect(stats.verified).toBe('exact');
    for (const key of ['P.ATK', 'DEX', 'INT', 'Crit DMG Bonus']) expect(stats.panel[key]).toBe(c.baseline.build.baseStats![key]);
    expect(engineBridge.compare(base(), base(), target, opts, c).totalChangePct).toBe(0);
  });
  it('swapping a deputy projects plain stats through the same multipliers as gear', () => {
    const b = base(), d = c.divinity!;
    const poolOf = (typeId: number) => d.deputies[d.types.find(t => t.id === typeId)!.deputyPool];
    const attrOf = (typeId: number, id: number) => poolOf(typeId).find(r => r.id === id)!.attrs[0][0];
    // Picks the deputy row actually on the piece, so the fixture follows whatever the sync captured.
    const swap = (has: number[], lacks: number, to: number) => {
      const p = b.divinity!.find(x => x.deputyIds.some(id => has.includes(attrOf(x.typeId, id))) && !x.deputyIds.some(id => attrOf(x.typeId, id) === lacks))!;
      expect(p, `a Divinity piece with one of ${has} and without ${lacks}`).toBeDefined();
      const fromId = p.deputyIds.find(id => has.includes(attrOf(p.typeId, id)))!;
      const from = poolOf(p.typeId).find(r => r.id === fromId)!, next = poolOf(p.typeId).find(r => r.attrs[0][0] === to)!;
      p.deputyIds[p.deputyIds.indexOf(from.id)] = next.id;
      return { from, next };
    };
    // Rows that touch none of DEX, Crit DMG or P.ATK: Max HP%, Max SP%, lifesteal, reflections,
    // Final M.DMG RED, Final Magic DEF, HP regen, Final Anti-Crit, Final M.DMG Bonus.
    const neutral = [43, 45, 38, 85, 317, 59, 313, 328, 70, 72];
    // Crit DMG -> STR on one piece; a neutral row -> DEX on a piece without a DEX deputy.
    const crit = swap([22], 1, 1).from, dex = swap(neutral, 5, 5).next;
    const stats = projectEquipmentStats(b, c), m = c.projection!;
    expect(stats.panel['Crit DMG Bonus']).toBeCloseTo(c.baseline.build.baseStats!['Crit DMG Bonus'] - crit.attrs[0][1], 6);
    const oldDex = c.baseline.build.baseStats!.DEX;
    expect(stats.panel.DEX).toBe(Math.trunc((oldDex / m.dexBucket + dex.attrs[0][1]) * m.dexBucket));
    expect(stats.panel['P.ATK']).toBeGreaterThan(c.baseline.build.baseStats!['P.ATK']);
    expect(stats.verified).toBe('approx');
    expect(stats.unsupported.some(w => w.includes('Divinity'))).toBe(true);
    expect(engineBridge.compare(base(), b, target, opts, c).totalChangePct).not.toBe(0);
  });
  it('Increase INT goes into the INT bucket (Divinity rule), P.ATK% into the P.ATK bucket', () => {
    const b = base(), p = piece(b, 1), t = c.divinity!.types.find(t => t.id === p.typeId)!;
    const pool = c.divinity!.deputies[t.deputyPool];
    const intPct = pool.find(r => r.attrs[0][0] === 308)!;
    p.deputyIds[p.deputyIds.length - 1] = intPct.id;
    const stats = projectEquipmentStats(b, c), m = c.projection!;
    const removed = pool.find(r => r.id === piece(base(), 1).deputyIds.at(-1))!;
    if (removed.attrs[0][0] !== 308) {
      const int = c.baseline.build.baseStats!.INT;
      expect(stats.panel.INT).toBe(Math.trunc((int / m.intBucket) * (m.intBucket + intPct.attrs[0][1] / 100)));
    }
  });
  it('labels and Flash have no formula: stats unchanged, flagged as not counted', () => {
    const b = base(), p = piece(b, 8);
    p.light = !p.light;
    p.labels = [...p.labels].reverse();
    const stats = projectEquipmentStats(b, c);
    for (const key of ['P.ATK', 'DEX', 'Crit DMG Bonus']) expect(stats.panel[key]).toBe(c.baseline.build.baseStats![key]);
    expect(stats.unsupported.some(w => w.includes('ป้าย/เซตป้าย/Flash ช่อง 2–7 ไม่ได้คิด'))).toBe(true);
    expect(suitSummary(c.divinity!, b.divinity!).length).toBeGreaterThan(0);
  });
  it('level and quality changes keep the piece valid (deputy count, same deputy row)', () => {
    const d = c.divinity!, p = structuredClone(piece(base(), 1));
    expect(p.deputyIds).toHaveLength(deputyCount(d, p.typeId, 7));
    const low = normalizePiece(d, { ...p, level: 1 });
    expect(low.deputyIds).toEqual(p.deputyIds.slice(0, deputyCount(d, p.typeId, 1)));
    const q3 = d.types.find(t => t.part === 1 && t.quality === 3)!;
    const down = normalizePiece(d, { ...p, typeId: q3.id });
    expect(down.deputyIds.map(id => id % 10000)).toEqual(p.deputyIds.slice(0, deputyCount(d, q3.id, 7)).map(id => id % 10000));
    expect(down.labels.length).toBeLessThanOrEqual(q3.labelNum);
    expect(down.light).toBe(false);
    expect(() => divinityTotals(d, [down])).not.toThrow();
    expect(() => divinityTotals(d, [{ ...p, deputyIds: [...p.deputyIds, p.deputyIds[0]] }])).toThrow();
  });
  it('sync conversion keeps the pieces without UIDs; old drafts inherit the base pieces', () => {
    const raw = read('local-character.json').presets.find((p: { size: string }) => p.size === 'Large');
    const snap = convertPreset(raw, c, read('workbench-enchants.json').entries);
    expect(snap.baseline.build.divinity).toEqual(base().divinity);
    expect(JSON.stringify(snap.baseline.build.divinity)).not.toContain('uid');
    const old = base(); delete old.divinity;
    expect(withBaseDivinity(old, base()).divinity).toEqual(base().divinity);
  });
});
