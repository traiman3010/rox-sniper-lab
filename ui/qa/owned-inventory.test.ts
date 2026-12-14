import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { engineBridge } from '../src/engine-bridge';
import { projectEquipmentStats } from '../src/equipment-stats';
import {
  backupRows, enchantPicks, matchEnchant, parseOwnedInventory, setsForPiece, withEnchantSet, type RawCharacter,
} from '../src/owned-inventory';
import type { Catalog } from '../src/types';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, '../data', file.replace(/^data\//, '')), 'utf8'));
let c: Catalog, raw: RawCharacter;
const target = { targetId: 'Phreeoni:160' }, opts = { seconds: 60, stacks: 'timeline' as const };
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => read(url.replace(/^\//, '')) }));
  c = await engineBridge.loadCatalog();
  raw = read('local-character.json');
});
const base = () => structuredClone(c.baseline.build);

describe('Enchant library parser (local-character.json, read only)', () => {
  it('reads every set in the file with active and backup rows, and the bag cards summed per card', () => {
    const inv = c.owned!;
    expect(inv).toBeDefined();
    // Count follows the synced file (18 sets on 7 Nov, 20 on 14 Dec), never a fixed number.
    expect(raw.enchantLibrary!.records.length).toBeGreaterThan(0);
    expect(inv.enchants).toHaveLength(raw.enchantLibrary!.records.length);
    expect(inv.enchants.every(e => e.active.length === 3 && e.backup.length === 3)).toBe(true);
    expect(inv.enchants.filter(e => e.unresolved.length)).toHaveLength(0);
    // Several stacks of one card (e.g. Chen Card 3 + 5) become one entry with the summed amount.
    const stacks = new Map<number, number[]>();
    for (const x of raw.bagCards!) stacks.set(x.id, [...(stacks.get(x.id) ?? []), x.amount ?? 0]);
    expect([...stacks.values()].some(a => a.length > 1)).toBe(true);
    for (const [id, amounts] of stacks)
      expect(inv.bagCards.find(x => x.id === id)!.amount).toBe(amounts.reduce((n, a) => n + a, 0));
    expect(new Set(inv.bagCards.map(x => x.id)).size).toBe(inv.bagCards.length);
    expect(inv.bagCards.reduce((n, x) => n + x.amount, 0)).toBe(raw.bagCards!.reduce((n, x) => n + (x.amount ?? 0), 0));
    // The bag gear list is not in the file: reported, never guessed.
    expect(inv.missing.join(' ')).toContain('อุปกรณ์ในกระเป๋า');
  });
  it('the 7 equipped pieces read back to the same 21 rows as the captured presets, and damage is unchanged', () => {
    const inv = c.owned!;
    for (const preset of c.presets!.filter(p => p.id !== 'PvP')) {
      const gear = preset.baseline.build.gear.filter(g => g.enchants.length);
      expect(gear).toHaveLength(7);
      let rows = 0;
      for (const g of gear) {
        const m = matchEnchant(inv, c, g, preset.id)!;
        expect(m, `${preset.id} ${g.slot}`).not.toBeNull();
        expect(m.set.usedBy[preset.id]).toBe(g.slot);
        expect(m.useBackup).toEqual([false, false, false]);
        expect(enchantPicks(m.set, m.useBackup)).toEqual([...g.enchants].sort((a, b) => a.row - b.row));
        rows += g.enchants.length;
      }
      expect(rows).toBe(21);
    }
    // Rebuild the Large gear from the parser's rows: same panel and same damage, to the last digit.
    const b = base(), rebuilt = base();
    for (const g of rebuilt.gear) {
      const m = g.enchants.length ? matchEnchant(inv, c, g, 'Large') : null;
      if (m) g.enchants = enchantPicks(m.set, m.useBackup);
    }
    expect(projectEquipmentStats(rebuilt, c).panel).toEqual(projectEquipmentStats(b, c).panel);
    const x = engineBridge.simulate(b, target, opts, c), y = engineBridge.simulate(rebuilt, target, opts, c);
    expect(y.total).toBe(x.total);
    expect(y.sources.map(s => [s.id, s.perHit])).toEqual(x.sources.map(s => [s.id, s.perHit]));
  });
  it('backup rows: Vesper\'s Sensor III row 1 Lv.13, bow row 3 Lv.14, and the engine takes them', () => {
    const inv = c.owned!, b = base();
    const armor = matchEnchant(inv, c, b.gear.find(g => g.slot === 'armor')!, 'Large')!.set;
    expect(c.items.find(i => i.id === b.gear.find(g => g.slot === 'armor')!.itemId)!.name).toBe("Vesper's Sensor III");
    expect(backupRows(armor)).toEqual([0]);
    expect(armor.backup[0]!.pick.level).toBe(13);
    expect(armor.backup[0]!.pick.propertyId).toBe(312); // Final Physical DEF 20.8 in the file
    const bow = matchEnchant(inv, c, b.gear.find(g => g.slot === 'weapon')!, 'Large')!.set;
    expect(backupRows(bow)).toEqual([2]);
    expect(bow.backup[2]!.pick).toEqual({ row: 2, libraryId: 1610103, propertyId: 377, level: 14 });
    // Switching the bow to its backup row changes only row 3 and goes through the normal projection.
    const swapped = withEnchantSet(b, 'weapon', bow, [false, false, true]);
    const g = swapped.gear.find(x => x.slot === 'weapon')!;
    expect(g.enchants.map(e => e.propertyId)).toEqual([334, 5, 377]);
    expect(matchEnchant(inv, c, g, 'Large')!.useBackup).toEqual([false, false, true]);
    const p = projectEquipmentStats(swapped, c);
    expect(p.panel['P.DMG Bonus']).toBeGreaterThan(projectEquipmentStats(b, c).panel['P.DMG Bonus']);
    expect(engineBridge.simulate(swapped, target, opts, c).total).toBeGreaterThan(engineBridge.simulate(b, target, opts, c).total);
  });
  it('sets offered for a piece follow equipment type and slot; spare sets go through the normal Enchant checks', () => {
    const inv = c.owned!, b = base();
    const acc = setsForPiece(inv, c, b.gear.find(g => g.slot === 'acc1')!);
    expect(acc.length).toBe(4);
    expect(acc.every(e => e.equipmentType === 501 && e.slots.includes('acc1'))).toBe(true);
    for (const g of b.gear)
      for (const s of setsForPiece(inv, c, g))
        expect(() => projectEquipmentStats(withEnchantSet(b, g.slot, s), c), `${g.slot} …${s.key}`).not.toThrow();
    expect(setsForPiece(inv, c, b.gear.find(g => g.slot === 'head')!)).toEqual([]);
  });
  it('a line the tables do not know is reported and its set is never used, not counted as zero', () => {
    const bad = structuredClone(raw);
    bad.enchantLibrary!.records[0].activeLines[0].attrId = 999999;
    const inv = parseOwnedInventory(bad, c);
    expect(inv.enchants[0].unresolved.length).toBe(1);
    expect(inv.enchants[0].active[0]).toBeNull();
    expect(inv.notes.join(' ')).toContain('ถอดไม่ได้');
    const talisman = base().gear.find(g => g.slot === 'talisman')!;
    expect(setsForPiece(inv, c, talisman).includes(inv.enchants[0])).toBe(false);
    expect(() => parseOwnedInventory({ ...raw, characterUid: '1' }, c)).toThrow();
  });
});
