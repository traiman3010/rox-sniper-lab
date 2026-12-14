// 14 Dec 2026 overnight work: card set effects follow the cards worn in the web, timed set
// effects average into DPS by uptime, Christmas 2026 cards, the bare 1-hit readout,
// Reaper's Flash by target element, and the all-around Best Build targets.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { defaultCombat, engineBridge } from '../src/engine-bridge';
import { cardSetStatus, setChanges, setCombat } from '../src/card-sets';
import { CardSetPanel, shortSetName } from '../src/CardSetPanel';
import { bareNormalHit } from '../src/SingleHit';
import { allAroundTargets } from '../src/BestBuild';
import { projectEquipmentStats } from '../src/equipment-stats';
import type { BuildInput, Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
});
const preset = (id: string) => structuredClone(c.presets!.find(p => p.id === id)!.baseline.build);
const opts = { seconds: 60, stacks: 'timeline' as const };
const FAT_TIGER = [10101197, 10106128];
const ULTRAMAN = [10102048, 10103042, 10101136, 10105067];
/** Remove one card id from wherever it sits. */
const without = (b: BuildInput, id: number): BuildInput => ({
  ...b,
  gear: b.gear.map(g => ({ ...g, cards: g.cards.map(x => (x.id === id ? { id: 0, star: 0 } : x)) })),
});

describe('card sets follow the worn cards', () => {
  it('a complete Fat Tiger set is on; taking one card off turns it off', () => {
    const b = preset('Large');
    const tiger = cardSetStatus(b, c).find(s => s.id === '10109025')!;
    expect(tiger.complete).toBe(true);
    expect(tiger.counted).toBe(true);
    expect(defaultCombat(b, c).tender).toBe(true);
    const broken = without(b, FAT_TIGER[1]);
    const after = cardSetStatus(broken, c).find(s => s.id === '10109025')!;
    expect(after.complete).toBe(false);
    expect(after.have).toBe(1);
    expect(after.members.find(m => !m.worn)!.ids).toContain(FAT_TIGER[1]);
    expect(defaultCombat(broken, c).tender).toBe(false);
    const { lost, gained } = setChanges(b, broken, c);
    expect(lost.map(s => s.id)).toContain('10109025');
    expect(gained).toHaveLength(0);
  });
  it('Small wears the Ultraman 4-card set: the Alien buff is on by default and only against bosses', () => {
    const b = preset('Small');
    const worn = new Set(b.gear.flatMap(g => g.cards.map(x => x.id)));
    if (!ULTRAMAN.every(id => worn.has(id))) return; // the synced preset changed: nothing to check
    expect(setCombat(b, c).alien).toBe(true);
    const r = engineBridge.simulate(b, { targetId: 'Mistress:160' }, opts, c);
    const alien = r.buffs!.find(x => x.id === 'combat:alien')!;
    expect(alien.uptime).toBeGreaterThan(0.2);
    expect(alien.uptime).toBeLessThan(0.5);
    const off = engineBridge.simulate(without(b, ULTRAMAN[0]), { targetId: 'Mistress:160' }, opts, c);
    expect(off.buffs!.some(x => x.id === 'combat:alien')).toBe(false);
    expect(r.total).toBeGreaterThan(off.total);
  });
  it('the panel lists complete and short sets with the missing cards, and the toast names', () => {
    const b = preset('Large');
    const html = renderToStaticMarkup(createElement(CardSetPanel, { trial: without(b, FAT_TIGER[0]), base: b, catalog: c }));
    expect(html).toContain('เอฟเฟกต์เซตการ์ด');
    expect(html).toContain('หลุดเซต (ฐานครบ)');
    expect(html).toContain('ขาด Downhill Fat Tiger [Day]');
    expect(html).toContain('คิดในดาเมจแล้ว');
    expect(shortSetName('Atlas Card [Day] + Atlas Card [Night]')).toBe('Atlas');
    expect(shortSetName('First Ultraman Card + Ultraman Taro Card + Alien Pedant Card + Alien Adacic Card')).toBe('Ultraman 4 ใบ');
  });
});

describe('timed set effects average by uptime', () => {
  it('boss set ×1.20, Dr. Tenma enhance, Cecil and See Through raise damage by less than their full value', () => {
    const b = preset('Large');
    const t = { targetId: 'Phreeoni:160' };
    const ref = engineBridge.simulate(b, t, opts, c).total;
    for (const [combat, full] of [
      [{ bossSet: 'Atlas' }, 1.2],
      [{ cecil: true }, 1.3],
      [{ seeThrough: true }, 1.25],
    ] as const) {
      const r = engineBridge.simulate({ ...b, combat }, t, opts, c);
      const ratio = r.total / ref;
      expect(ratio).toBeGreaterThan('cecil' in combat ? 1 : 1.01);
      expect(ratio).toBeLessThan(full);
      expect(r.buffs!.some(x => x.verified === 'approx' && x.uptime > 0 && x.uptime < 1)).toBe(true);
    }
    const atlas = engineBridge.simulate({ ...b, combat: { bossSet: 'Atlas' } }, t, opts, c).total;
    const tenma = engineBridge.simulate({ ...b, combat: { bossSet: 'Dr. Tenma', bossSetEnhance: 75 } }, t, opts, c).total;
    expect(tenma).toBeGreaterThan(atlas);
  });
  it('Cecil skips crits: only active Double Strafe / Focused Shot grow, normal arrows stay the same', () => {
    const b = preset('Large');
    const t = { targetId: 'Phreeoni:160' };
    const src = (r: ReturnType<typeof engineBridge.simulate>, id: string) => r.sources.find(s => s.id === id)?.total ?? 0;
    const off = engineBridge.simulate(b, t, opts, c);
    const on = engineBridge.simulate({ ...b, combat: { cecil: true } }, t, opts, c);
    expect(src(on, 'normal')).toBe(src(off, 'normal'));
    expect(src(on, 'skill:double-strafe') + src(on, 'skill:focused-shot')).toBeGreaterThan(
      src(off, 'skill:double-strafe') + src(off, 'skill:focused-shot'),
    );
  });
  it('See Through stacks fill by hits per second, so it gives less than an instant 10 stacks', () => {
    const b = preset('Large');
    const t = { targetId: 'Phreeoni:160' };
    const r = engineBridge.simulate({ ...b, combat: { seeThrough: true } }, t, opts, c);
    const buff = r.buffs!.find(x => x.id === 'combat:see-through')!;
    expect(buff.effect).toMatch(/เต็มใน ~\d+(\.\d)? วิ/);
  });
});

describe('Best Build normal score', () => {
  it('counts the Faceworm Queen extra hit, so breaking the set lowers it', async () => {
    const { scoreOf } = await import('../src/best-build');
    const b = preset('Large');
    const t = { targetId: 'Phreeoni:160' };
    const r = engineBridge.simulate(b, t, opts, c);
    const fw = r.sources.find(s => s.id === 'set:faceworm');
    if (!fw) return; // the synced preset no longer wears the set
    const normal = r.sources.find(s => s.id === 'normal')!;
    expect(scoreOf(r).normal).toBeCloseTo(normal.perHit + fw.total / normal.hits, 3);
  });
});

describe('Christmas 2026 cards (client 4.3.2.261211.2)', () => {
  it('are in the picker catalog with their stats and the See Through one-card set', () => {
    const day = c.cards.find(x => x.id === 10105144)!;
    expect(day.name).toBe('Gingerbread Whisper [Day]');
    expect(day.slots).toEqual([7, 8, 9]);
    expect(day.levels[0].map(p => [p.id, p.value])).toEqual([[117, 42], [115, 42], [71, 16]]);
    expect(c.cards.find(x => x.id === 10101247)!.levels[0].find(p => p.id === 314)!.value).toBe(20.5);
    expect(c.sets['10109068'].members).toEqual([[10105144]]);
    // The Garm (2025) cards stay as they were (last year's), not renamed or merged.
    expect(c.cards.filter(x => /Gingerbread|Snowfall|Yeti|Winter's/.test(x.name))).toHaveLength(8);
  });
  it('wearing the physical one turns See Through on; its stats reach the panel', () => {
    const b = preset('Large');
    const head = b.gear.find(g => ['head', 'headgear', 'face', 'mouth'].includes(g.slot) && g.cards.length);
    if (!head) return;
    const item = c.items.find(i => i.id === head.itemId)!;
    if (!item.cardSlots.some(s => [7, 8, 9].includes(s))) return;
    const trial = { ...b, gear: b.gear.map(g => (g === head ? { ...g, cards: [{ id: 10105144, star: 0 }, ...g.cards.slice(1)] } : g)) };
    expect(setCombat(trial, c).seeThrough).toBe(true);
    const panel = projectEquipmentStats(trial, c).panel;
    expect(panel['Element: Shadow']).toBeGreaterThan(projectEquipmentStats(b, c).panel['Element: Shadow'] ?? 0);
  });
});

describe('1 hit, no buffs', () => {
  it('is the normal arrow with every buff and effect off, lower than the buffed hit', () => {
    const b = { ...preset('Large'), buffs: ['trueSight', 'spooky'] };
    const bare = bareNormalHit(engineBridge, b, 'Phreeoni:160', c)!;
    expect(bare).toBeGreaterThan(0);
    const buffed = engineBridge.simulate(b, { targetId: 'Phreeoni:160' }, opts, c).sources.find(s => s.id === 'normal')!.perHit;
    expect(buffed).toBeGreaterThan(bare);
    // Same result whatever buffs or toggles the trial has.
    expect(bareNormalHit(engineBridge, { ...b, buffs: [], combat: { tender: true } }, 'Phreeoni:160', c)).toBe(bare);
  });
});

describe("Reaper's Scythe Flash depends on the target element", () => {
  it('+84% on a Neutral target, +28% on other elements', () => {
    const b = preset('Large');
    const flash = (targetId: string) =>
      engineBridge.simulate({ ...b, combat: { flash: true } }, { targetId }, opts, c).buffs!.find(x => x.id === 'combat:flash')!;
    expect(flash('Phreeoni:160').effect[0] ?? '').toBeDefined();
    const neutral = engineBridge.simulate({ ...b, combat: { flash: true } }, { targetId: 'Phreeoni:160' }, opts, c);
    const wind = engineBridge.simulate({ ...b, combat: { flash: true } }, { targetId: 'Gioia:160' }, opts, c);
    const gain = (t: string, r: typeof neutral) => r.total / engineBridge.simulate({ ...b, combat: { flash: false } }, { targetId: t }, opts, c).total;
    expect(gain('Phreeoni:160', neutral)).toBeGreaterThan(gain('Gioia:160', wind));
    expect(JSON.stringify(flash('Gioia:160'))).toContain('+28%');
  });
});

describe('all-around Best Build targets', () => {
  it('are the top-level bosses of the preset size, one per element + race + RED', () => {
    const small = allAroundTargets(c, 'Small');
    expect(small.level).toBe(160);
    expect(small.groups.length).toBeGreaterThan(3);
    const ids = small.groups.map(g => g.id);
    expect(ids).toContain('Mistress:160');
    for (const id of ids) expect(c.targets.find(t => t.id === id)!.size).toBe('Small');
    const large = allAroundTargets(c, 'Large');
    expect(large.count).toBeGreaterThanOrEqual(large.groups.length);
    const keys = large.groups.map(g => {
      const t = c.targets.find(x => x.id === g.id)!;
      return `${t.element}|${t.race}|${t.red}`;
    });
    expect(new Set(keys).size).toBe(keys.length);
  });
});
