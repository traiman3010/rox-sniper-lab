import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CombatEffects } from '../src/CombatEffects';
import { defaultCombat, engineBridge } from '../src/engine-bridge';
import { enchantTier, projectEquipmentStats } from '../src/equipment-stats';
import type { Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// URLs such as /data/x.json, /preview-catalog.json map onto the shared sniper-lab/data folder.
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
});
const base = () => structuredClone(c.baseline.build);
const target = { targetId: 'Phreeoni:160' }, opts = { seconds: 60, stacks: 'timeline' as const };
describe('in-combat gear effects (25 Oct, L3–L9)', () => {
  it('defaults follow the captured Large gear and can be switched off', () => {
    const d = defaultCombat(base(), c);
    expect(d).toMatchObject({ tender: true, nian: true, faceworm: true, weaponRefine: 11, vesper: true, vesperLevel: 3, mystic: true, mysticLevel: 2, alien: false });
    expect(['shadow', 'shadow+timeholder']).toContain(d.ace);
    const on = engineBridge.simulate(base(), target, opts, c);
    expect(on.sources.some(s => s.id === 'set:faceworm')).toBe(true);
    const off = base();
    off.combat = { tender: false, flash: false, nian: false, faceworm: false, vesper: false, mystic: false };
    const r = engineBridge.simulate(off, target, opts, c);
    expect(r.sources.some(s => s.id === 'set:faceworm')).toBe(false);
    expect(r.total).toBeLessThan(on.total);
  });
  it('Spear of Eternity defaults from the synced light; slot 8 Flash follows its own light', () => {
    const b = base();
    const lit = (part: number, light: boolean) => { b.divinity!.find(p => p.part === part)!.light = light; };
    lit(1, false); lit(8, true);
    expect(defaultCombat(b, c)).toMatchObject({ spear: false, flash: true });
    lit(1, true); lit(8, false); // staged snapshot 7 Nov: Spear lit, Reaper's Scythe not
    expect(defaultCombat(b, c)).toMatchObject({ spear: true, flash: false });
    const on = engineBridge.simulate(b, target, opts, c);
    expect(on.buffs?.find(x => x.id === 'combat:spear')?.uptime).toBeGreaterThan(0.4);
    expect(on.buffs?.some(x => x.id === 'combat:flash')).toBe(false);
    const off = structuredClone(b); off.combat = { spear: false };
    expect(on.total).toBeGreaterThan(engineBridge.simulate(off, target, opts, c).total);
  });
  it('the Spear toggle renders with its uptime hint, default state and manual-change mark', () => {
    const b = base();
    b.divinity!.find(p => p.part === 1)!.light = true;
    const html = (build: typeof b) => renderToStaticMarkup(createElement(CombatEffects, { trial: build, catalog: c, onChange: () => {} }));
    const row = (s: string) => s.slice(s.indexOf('Spear of Eternity'), s.indexOf('Divinity ช่อง 8'));
    const auto = row(html(b));
    expect(auto).toContain('×1.84');
    expect(auto).toContain('6 วิ ทุก ~12–15 วิ');
    expect(auto).toMatch(/type="checkbox"[^>]*checked/);
    expect(auto).not.toContain('ปรับเอง');
    const manual = row(html({ ...b, combat: { spear: false } }));
    expect(manual).toContain('ปรับเอง');
    expect(manual).not.toMatch(/type="checkbox"[^>]*checked/);
  });
  it('Eternal Chaos: both parts on by default (switchable); formulas reproduce the in-game buff', () => {
    expect(defaultCombat(base(), c)).toMatchObject({ eternalChaos: true, eternalChaosShadow: true, eternalChaosShadowLevel: 4, eternalChaosTotal: 20 });
    expect(defaultCombat(base(), c).eternalChaosStat).toBe(11714);
    const hit = (combat: Record<string, unknown>) => {
      const b = base();
      b.combat = { tender: false, flash: false, spear: false, nian: false, eternalChaos: false, eternalChaosShadow: false, ...combat };
      return engineBridge.simulate(b, target, { seconds: 1, stacks: 'full' }, c).sources.find(s => s.id === 'normal')!.perHit;
    };
    const off = hit({}), on0 = hit({ eternalChaos: true, eternalChaosStat: 0 }), on2000 = hit({ eternalChaos: true, eternalChaosStat: 2000 });
    expect(on0).toBeGreaterThan(off);
    expect(on2000).toBeGreaterThan(on0);
    expect(hit({ eternalChaos: true, eternalChaosStat: 49 })).toBeGreaterThan(on0); // continuous, no 50-point floor
    expect(hit({ eternalChaos: true })).toBeGreaterThan(on2000); // default caster INT 11714
    const sh4 = hit({ eternalChaosShadow: true }), sh5 = hit({ eternalChaosShadow: true, eternalChaosShadowLevel: 5 });
    expect(sh4).toBeGreaterThan(off);
    expect(sh5).toBeGreaterThan(sh4);
    expect(hit({ eternalChaosShadow: true, eternalChaosTotal: 15 })).toBeLessThan(sh4);
    expect(hit({ eternalChaos: true, eternalChaosStat: 0, eternalChaosTotal: 15 })).toBeLessThan(on0);
    const r = engineBridge.simulate({ ...base(), combat: { eternalChaosStat: 11714 } }, target, opts, c);
    expect(r.buffs?.find(x => x.id === 'combat:eternal-chaos')?.uptime).toBe(1);
  });
  it('Eternal Chaos rows show their input boxes only when on', () => {
    const html = (combat: Record<string, unknown>) =>
      renderToStaticMarkup(createElement(CombatEffects, { trial: { ...base(), combat }, catalog: c, onChange: () => {} }));
    const off = html({ eternalChaos: false, eternalChaosShadow: false });
    expect(off).toContain('Eternal Chaos MAX');
    expect(off).not.toContain('INT หรือ AGI ของผู้ร่าย');
    expect(off).not.toContain('เลเวล Eternal Chaos (Shadow)');
    const on = html({});
    expect(on).toContain('INT หรือ AGI ของผู้ร่าย');
    expect(on).toContain('เลเวล Eternal Chaos (Shadow)');
    expect(on).toContain('เลเวลรวม 20 = 70%');
    expect(on).toContain('เทียบกับเทส L10 ให้ปิดทั้งสองแถว');
    expect(on).toContain('เลเวลรวมของคู่แสดง');
  });
  it('Alien set only counts against MVP/Mini/Boss targets', () => {
    const b = base(); b.combat = { alien: true };
    const boss = engineBridge.simulate(b, target, opts, c);
    expect(boss.buffs?.find(x => x.id === 'combat:alien')?.uptime).toBeGreaterThan(0);
    expect(boss.total).toBeGreaterThan(engineBridge.simulate(base(), target, opts, c).total);
  });
});
describe('equipment UI -> real Claude API', () => {
  it('preserves the captured Large panel, including Warg only once, without mutation', () => {
    const original = JSON.stringify(c.baseline);
    const stats = engineBridge.resolveStats(base(), c);
    for (const key of ['P.ATK', 'DEX', 'INT', 'Crit DMG Bonus', 'P.DMG Bonus'])
      expect(stats.panel[key]).toBeCloseTo(c.baseline.build.baseStats![key], 8);
    expect(JSON.stringify(c.baseline)).toBe(original);
  });
  it('same build gives zero difference using the real damage API', () => {
    const r = engineBridge.compare(base(), base(), target, opts, c);
    expect(r.totalChangePct).toBe(0);
    expect(r.b.sources.some(s => s.id === 'bird:falconry')).toBe(true);
    expect(r.b.sources.every(s => s.verified !== 'exact')).toBe(true);
    // 22 Oct: presets default to 5.25 attacks/s (was the bare 3.38).
    expect(r.b.attackRate?.effective).toBe(5.25);
    expect(r.b.warnings.some(w => w.includes('5.25'))).toBe(true);
  });
  it('a real unowned weapon tier changes stats and damage and is labelled approx', () => {
    const b = base(), g = b.gear.find(g => g.slot === 'weapon')!;
    const item = c.items.find(i => i.family === 'Mystic Longbow' && i.tier === 7)!;
    expect(item).toBeDefined(); g.itemId = item.id;
    const stats = engineBridge.resolveStats(b, c);
    expect(stats.verified).toBe('approx');
    expect(stats.panel['P.ATK']).not.toBe(c.baseline.build.baseStats!['P.ATK']);
    expect(engineBridge.compare(base(), b, target, opts, c).totalChangePct).not.toBe(0);
  });
  it('refine and upgrade affect the approximate panel rather than just their labels', () => {
    const b = base(), g = b.gear.find(g => g.slot === 'weapon')!;
    g.refine = 12; g.upgrade = 261;
    expect(engineBridge.resolveStats(b, c).panel['P.ATK']).toBeGreaterThan(c.baseline.build.baseStats!['P.ATK']);
  });
  it('static card replacement changes crit damage; API does not re-add its stats', () => {
    const b = base(), g = b.gear.find(g => g.slot === 'weapon')!;
    const item = c.items.find(i => i.id === g.itemId)!;
    const card = c.cards.find(ca => ca.slots.some(s => item.cardSlots.includes(s)) && ca.levels[0]?.some(p => p.id === 22));
    expect(card).toBeDefined(); g.cards[0] = { id: card!.id, star: 0 };
    const stats = engineBridge.resolveStats(b, c);
    expect(stats.panel['Crit DMG Bonus']).not.toBe(c.baseline.build.baseStats!['Crit DMG Bonus']);
    expect(stats.unsupported.some(w => w.includes('เพิ่มเลเวลสกิล'))).toBe(true);
  });
  it('weapon occupies two awakening slots: enchant IX -> VIII recalculates other pieces', () => {
    const b = base(), g = b.gear.find(g => g.slot === 'weapon')!;
    expect(enchantTier(b.gear, c)).toBe(9);
    g.enchants[0].level = 10; // weapon total 39, counted twice
    expect(enchantTier(b.gear, c)).toBe(8);
    const stats = projectEquipmentStats(b, c);
    expect(stats.panel['Neutral Enhance']).toBeLessThan(c.baseline.build.baseStats!['Neutral Enhance']);
    expect(stats.unsupported.some(w => w.includes('9 → 8'))).toBe(true);
  });
  it('unsupported card stars and enchant rows stop calculation instead of inventing values', () => {
    const b = base(); b.gear[0].cards[0].star = 999;
    expect(() => projectEquipmentStats(b, c)).toThrow(/ดาว/);
    const d = base(); d.gear[0].enchants[0].row = 99;
    expect(() => projectEquipmentStats(d, c)).toThrow(/Enchant/);
  });
  it('precision checkbox selects Claude API precision without changing saved learned levels', () => {
    const b = base(), before = engineBridge.simulate(b, target, opts, c);
    b.buffs.push('precision'); const after = engineBridge.simulate(b, target, opts, c);
    expect(before.sources.some(s => s.id === 'precision')).toBe(false);
    expect(after.sources.some(s => s.id === 'precision')).toBe(true);
    expect(c.baseline.build.buffs).toEqual([]);
  });
});
describe('engine fixes of 22 Oct through the bridge', () => {
  it('passes Warg as panelIncludes instead of dividing P.ATK by 1.5', () => {
    const stats = engineBridge.resolveStats(base(), c);
    expect(stats.panel['P.ATK']).toBe(c.baseline.build.baseStats!['P.ATK']);
    expect(stats.sources.some(s => s.from.includes('รวมในพาเนลแล้ว'))).toBe(true);
  });
  it('all five buffs change the result and are labelled approx', () => {
    const off = engineBridge.simulate(base(), target, opts, c);
    for (const id of ['trueSight', 'improve', 'array', 'spooky', 'precision']) {
      const b = base(); b.buffs = [id];
      const r = engineBridge.simulate(b, target, opts, c);
      expect(r.total, id).not.toBe(off.total);
      expect(r.sources.every(s => s.verified !== 'exact'), id).toBe(true);
    }
  });
  it('attack rate is adjustable and a gain above the 6/s cap has no effect', () => {
    const a = base(), b = base(); a.attackRate = 6; b.attackRate = 7;
    const r = engineBridge.compare(a, b, target, opts, c);
    expect(r.aspdNoEffect).toBe(true);
    expect(r.totalChangePct).toBe(0);
    const slow = base(); slow.attackRate = 5;
    expect(engineBridge.compare(slow, base(), target, opts, c).totalChangePct).toBeGreaterThan(0);
  });
});
describe('P.DMG Bonus Rate (owner rule, 22 Oct)', () => {
  it('multiplies the panel P.DMG Bonus by the rate change (Menblatt Card +34%)', () => {
    const b = base();
    b.gear[0].cards[0] = { id: 10101142, star: 0 };
    const stats = projectEquipmentStats(b, c);
    const flat = stats.sources.filter(x => x.stat === 'P.DMG Bonus' && x.from === 'อุปกรณ์ · approx').reduce((n, x) => n + x.value, 0);
    const anchor = c.baseline.build.baseStats!['P.DMG Bonus'];
    expect(stats.panel['P.DMG Bonus']).toBeCloseTo((anchor + flat) * 1.34, 6);
    expect(stats.sources.some(x => x.from.includes('+34%'))).toBe(true);
    expect(stats.panel['P.DMG Bonus Percentage']).toBeCloseTo(c.baseline.build.baseStats!['P.DMG Bonus Percentage'] + 34, 6);
  });
});
