// 14 Dec 2026: after "use as baseline" the sync helper merges that read into sniper-lab/data so
// Best Build sees the new owned items. The staged profile only has the read preset fresh (its
// other presets are the old helper base), so only that preset + the shared inventory may move.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helper module without types
import { mergeOwned } from '../../../claude/app/server/owned-sync.mjs';
import { validateCharacterReview } from '../../engine/src/core/character-profile';

const here = path.dirname(fileURLToPath(import.meta.url));
const staging = path.resolve(here, '../../../claude/app/research/sync-staging');
const current = JSON.parse(fs.readFileSync(path.resolve(here, '../../data/local-character.json'), 'utf8'));
/** Newest staged read of one size that is not the current baseline of that size. */
const stagedOf = (size: string) => {
  if (!fs.existsSync(staging)) return null;
  for (const d of fs.readdirSync(staging).sort().reverse()) {
    const f = path.join(staging, d, 'local-character.json');
    if (!fs.existsSync(f)) continue;
    const meta = JSON.parse(fs.readFileSync(path.join(staging, d, 'meta.json'), 'utf8'));
    if (meta.size !== size) continue;
    const staged = JSON.parse(fs.readFileSync(f, 'utf8'));
    const fresh = staged.presets.find((p: { size: string }) => p.size === size);
    if (fresh.timestampUtc !== current.presets.find((p: { size: string }) => p.size === size)?.timestampUtc) return staged;
  }
  return null;
};

describe('owned-items refresh after sync', () => {
  it('takes only the read preset and the shared inventory; other presets and their sources stay', () => {
    const staged = stagedOf('Small');
    if (!staged) return; // no newer staged read on this machine
    const merged = mergeOwned(current, staged, 'Small');
    const at = (x: typeof current, s: string) => x.presets.find((p: { size: string }) => p.size === s);
    expect(at(merged, 'Small').timestampUtc).toBe(at(staged, 'Small').timestampUtc);
    for (const s of ['Large', 'Medium']) expect(at(merged, s)).toEqual(at(current, s));
    expect(merged.ownedRunes).toEqual(staged.ownedRunes);
    expect(merged.bagCards).toEqual(staged.bagCards);
    // Enchant sets come from the read; usedBy of the other presets stays from the current file.
    type Rec = { uid: string; usedBy?: { size: string }[] };
    for (const r of merged.enchantLibrary.records as Rec[]) {
      const old = (current.enchantLibrary.records as Rec[]).find(x => x.uid === r.uid);
      const fresh = (staged.enchantLibrary.records as Rec[]).find(x => x.uid === r.uid)!;
      expect(r.usedBy!.filter(u => u.size === 'Small')).toEqual(fresh.usedBy!.filter(u => u.size === 'Small'));
      if (old) expect(r.usedBy!.filter(u => u.size !== 'Small')).toEqual(old.usedBy!.filter(u => u.size !== 'Small'));
    }
    const snaps = merged.sources.filter((s: { file: string }) => s.file.includes('character-snapshot-'));
    expect(snaps).toHaveLength(3);
    // validateCharacterReview may normalise its input in place: give it a copy.
    expect(validateCharacterReview(structuredClone(merged)).presets).toHaveLength(3);
  });
  it('re-applying the last adopted read leaves the file unchanged', () => {
    // The shared inventory comes from the most recently adopted read, so only that one is a no-op.
    const history = path.resolve(here, '../../data/owned-sync-history');
    if (!fs.existsSync(history)) return;
    const last = fs.readdirSync(history).sort().at(-1);
    const dir = last && path.join(staging, last);
    if (!dir || !fs.existsSync(path.join(dir, 'local-character.json'))) return;
    const size = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).size;
    const staged = JSON.parse(fs.readFileSync(path.join(dir, 'local-character.json'), 'utf8'));
    const ts = (x: typeof current) => x.presets.find((p: { size: string }) => p.size === size)?.timestampUtc;
    if (ts(staged) !== ts(current)) return; // file changed by hand since
    // Through JSON like the written file (the read can hold -0, which the file stores as 0).
    expect(JSON.parse(JSON.stringify(mergeOwned(current, staged, size)))).toEqual(current);
  });
  it('the sync review lists a card taken off the weapon', async () => {
    const { cardChanges } = await import('../src/SyncReview');
    const build = {
      gear: [{ slot: 'weapon', itemId: 1, cards: [{ id: 10, star: 0 }, { id: 20, star: 0 }, { id: 20, star: 0 }] }],
    } as never;
    const after = { gear: [{ slot: 'weapon', itemId: 1, cards: [{ id: 10, star: 0 }, { id: 20, star: 0 }, { id: 0, star: 0 }] }] } as never;
    const c = { cards: [{ id: 20, name: 'Ice Titan Card' }], items: [{ id: 1, name: 'Bow' }] } as never;
    expect(cardChanges(build, after, c)).toEqual([{ slot: 'weapon', item: 'Bow', removed: ['Ice Titan Card'], added: [] }]);
    expect(cardChanges(build, build, c)).toEqual([]);
  });
  it('refuses a read of another character or a size the read does not hold', () => {
    const staged = stagedOf('Small');
    if (!staged) return;
    expect(() => mergeOwned(current, { ...staged, characterUid: '1' }, 'Small')).toThrow();
    expect(() => mergeOwned(current, { ...staged, presets: [] }, 'Small')).toThrow();
  });
});
