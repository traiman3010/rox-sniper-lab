import { describe, it, expect } from "vitest";
import { defaultBuild } from "./model";
import {
  newOwnedRune,
  replaceRuneStats,
  parseRuneStore,
  emptyRuneStore,
  runeAttributeContribution,
  compareOwnedRunes,
  sourceRuneContribution,
  allowedRuneLabels,
  importRuneContainer,
  type DivinityCatalog,
} from "./divinity-comparison";
import { readFileSync } from "node:fs";
import type { Catalog, Target } from "./types";
const data = (n: string) =>
  JSON.parse(readFileSync(n === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${n}.json`, "utf8"));
const c: Catalog = {
  equipment: data("equipment"),
  cards: data("cards"),
  skills: data("skills"),
  targets: data("monsters").map((t: Target) => ({
    ...t,
    id: `${t.name}:${t.level}`,
  })),
  enchants: data("enchants"),
  elements: data("elements"),
  audit: data("legacy-audit"),
  meta: data("meta"),
};
const catalog: DivinityCatalog = {
  schemaVersion: 1,
  baseline: "4.2.5.260928.2",
  types: [
    {
      id: 104,
      part: 1,
      quality: 4,
      name: { en: "Spear", th: "" },
      lightId: 1,
      labelNum: 2,
    },
    {
      id: 204,
      part: 2,
      quality: 4,
      name: { en: "Hammer", th: "" },
      lightId: 2,
      labelNum: 2,
    },
  ],
  labels: [],
  suits: [],
  lights: [],
  mainAttributes: [],
  deputyAttributes: [],
};
describe("Divinity swaps using a panel that already includes the old piece", () => {
  it("preserves the character when swapping to an identical piece and does not mutate inputs", () => {
    const b = defaultBuild(),
      piece = newOwnedRune(104, "same");
    piece.contribution.dex = 200;
    piece.contribution.increaseDex = 5;
    piece.contribution.patk = 500;
    piece.contribution.atkPercent = 10;
    const before = JSON.stringify(b),
      next = replaceRuneStats(b, piece, piece);
    expect(next.stats.patk).toBeCloseTo(b.stats.patk, 8);
    expect(next.stats.dex).toBeCloseTo(b.stats.dex, 8);
    expect(next.stats.atkMultiplier).toBe(b.stats.atkMultiplier);
    expect(JSON.stringify(b)).toBe(before);
  });
  it("removes flat DEX, Increase DEX, flat P.ATK and ATK% before adding the replacement", () => {
    const b = defaultBuild(),
      old = newOwnedRune(104, "old"),
      next = newOwnedRune(104, "new");
    old.contribution = {
      ...old.contribution,
      dex: 100,
      increaseDex: 10,
      patk: 1000,
      atkPercent: 20,
    };
    next.contribution = {
      ...next.contribution,
      dex: 200,
      increaseDex: 20,
      patk: 2000,
      atkPercent: 40,
    };
    b.stats.dex = 1100;
    b.stats.increaseDex = 10;
    b.stats.atkMultiplier = 2;
    b.stats.patk = 100000;
    const r = replaceRuneStats(b, old, next);
    expect(r.stats.dex).toBe(1320);
    expect(r.stats.atkMultiplier).toBe(2.2);
    expect(r.stats.patk).toBeCloseTo((50000 + 1000 + 2200) * 2.2);
    const reverse = replaceRuneStats(r, next, old);
    expect(reverse.stats.dex).toBeCloseTo(1100);
    expect(reverse.stats.patk).toBeCloseTo(100000);
  });
  it("uses measured attack rate only when explicitly supplied and rejects impossible removal", () => {
    const b = defaultBuild(),
      p = newOwnedRune(104, "new");
    p.attackRate = 3;
    expect(replaceRuneStats(b, null, p).stats.attackRate).toBe(3);
    p.contribution.dex = 10000000;
    expect(() => replaceRuneStats(b, p, newOwnedRune(104, "zero"))).toThrow();
  });
});
describe("Pinned Divinity catalog joins", () => {
  const real: DivinityCatalog = data("divinity-catalog");
  const spear = real.types.find((t) => t.part === 1 && t.quality === 4)!;
  it("adds repeated owned deputy IDs and both attributes of paired rows", () => {
    const dex = real.deputyAttributes.find(
      (a) =>
        a.poolId === spear.deputyAttributePoolId &&
        a.attributes.some((s) => s.attrId === 5),
    )!;
    const pair = real.deputyAttributes.find(
      (a) =>
        a.poolId === spear.deputyAttributePoolId &&
        a.attributes.some((s) => s.attrId === 146) &&
        a.attributes.some((s) => s.attrId === 152),
    )!;
    const p = newOwnedRune(spear.id, "real source joins");
    p.deputyIds = [dex.id, dex.id, pair.id];
    const result = sourceRuneContribution(real, p, "Neutral");
    expect(result.contribution.dex).toBe(
      dex.attributes.find((a) => a.attrId === 5)!.rawValue * 2,
    );
    expect(result.contribution.neutralEnhance).toBeCloseTo(
      pair.attributes.find((a) => a.attrId === 146)!.rawValue * 100,
    );
    expect(result.contribution.elementEnhance).toBe(
      result.contribution.neutralEnhance,
    );
    expect(result.unsupported.some((a) => a.attrId === 152)).toBe(true);
  });
  it("rejects cross-quality deputy pools, wrong-position labels, excess labels and another baseline", () => {
    const p = newOwnedRune(spear.id, "source");
    const store = { ...emptyRuneStore(), pieces: [p] };
    p.deputyIds = [
      real.deputyAttributes.find(
        (a) => a.poolId !== spear.deputyAttributePoolId,
      )!.id,
    ];
    expect(() => parseRuneStore(store, real)).toThrow();
    p.deputyIds = [];
    const allowed = allowedRuneLabels(real, spear.id);
    expect(allowed).toHaveLength(6);
    p.labelIds = [
      real.labels.find((l) => !allowed.some((a) => a.id === l.id))!.id,
    ];
    expect(() => parseRuneStore(store, real)).toThrow();
    p.labelIds = [allowed[0].id, allowed[1].id, allowed[2].id];
    expect(() => parseRuneStore(store, real)).toThrow();
    p.labelIds = [];
    expect(() =>
      parseRuneStore({ ...store, baseline: "unmatched" }, real),
    ).toThrow();
  });
  it("imports 64 retained pieces without losing int64 UIDs or treating source totals as verified", () => {
    const gold = real.types.filter((t) => t.quality === 4);
    const Runes = Array.from({ length: 64 }, (_, i) => ({
      uid: String(9007199254740993n + BigInt(i)),
      staticId: gold[Math.floor(i / 8)].id,
      level: 7,
      deputyAttributeIds: [30005, 30005],
      labels: [],
      light: i === 0,
    }));
    const source = {
      format: "rox-rune-container-v1",
      baseline: real.baseline,
      container: { Runes },
      authorization: "must not be retained",
    };
    const before = JSON.stringify(source),
      store = importRuneContainer(source, real, "Neutral");
    expect(store.pieces).toHaveLength(64);
    expect(store.pieces[0].id).toBe("server:9007199254740993");
    expect(store.pieces[0].contribution.dex).toBe(210);
    expect(store.pieces[0].lightActivated).toBe(true);
    expect(
      store.pieces.every((p) => !p.verifiedStats && p.flashUptime === null),
    ).toBe(true);
    expect(JSON.stringify(store)).not.toContain("must not be retained");
    expect(JSON.stringify(source)).toBe(before);
    expect(store.currentId).toBeNull();
  });
  it("rejects unsafe numeric UIDs, duplicate snapshots, missing baseline and partial update messages", () => {
    const rune = { uid: "1", staticId: spear.id, level: 7 };
    const snapshot = {
      format: "rox-rune-container-v1",
      baseline: real.baseline,
      container: { Runes: [rune] },
    };
    expect(() =>
      importRuneContainer(
        {
          ...snapshot,
          container: { Runes: [{ ...rune, uid: 9007199254740992 }] },
        },
        real,
        "Neutral",
      ),
    ).toThrow();
    expect(() =>
      importRuneContainer(
        { ...snapshot, container: { Runes: [rune, rune] } },
        real,
        "Neutral",
      ),
    ).toThrow();
    expect(() =>
      importRuneContainer(
        { ...snapshot, baseline: undefined },
        real,
        "Neutral",
      ),
    ).toThrow();
    expect(() =>
      importRuneContainer(
        { ...snapshot, container: { runes: [rune] } },
        real,
        "Neutral",
      ),
    ).toThrow();
  });
});
describe("Divinity comparisons and imports", () => {
  it("rejects duplicates, invalid current IDs, unknown types and non-finite contributions", () => {
    const p = newOwnedRune(104, "piece"),
      s = { ...emptyRuneStore(), pieces: [p] };
    expect(() => parseRuneStore({ ...s, pieces: [p, p] })).toThrow();
    expect(() => parseRuneStore({ ...s, currentId: "missing" })).toThrow();
    expect(() =>
      parseRuneStore({ ...s, pieces: [{ ...p, typeId: 999 }] }, catalog),
    ).toThrow();
    expect(() =>
      parseRuneStore({
        ...s,
        pieces: [{ ...p, contribution: { ...p.contribution, dex: NaN } }],
      }),
    ).toThrow();
  });
  it("requires verified original contribution and rejects cross-slot replacement", () => {
    const a = newOwnedRune(104, "original"),
      b = newOwnedRune(204, "other");
    let s = { ...emptyRuneStore(), pieces: [a, b], currentId: a.id };
    expect(
      compareOwnedRunes(defaultBuild(), c, catalog, s).every((r) => r.error),
    ).toBe(true);
    a.verifiedStats = true;
    expect(
      compareOwnedRunes(defaultBuild(), c, catalog, s).find(
        (r) => r.piece.id === b.id,
      )?.error,
    ).toContain("คนละตำแหน่ง");
  });
  it("does not infer activated Flash from +7 and excludes missing Flash uptime", () => {
    const a = newOwnedRune(104, "original");
    a.verifiedStats = true;
    const s = { ...emptyRuneStore(), pieces: [a], currentId: a.id },
      build = defaultBuild();
    build.flash.enabled = true;
    const r = compareOwnedRunes(build, c, catalog, s)[0];
    expect(r.build!.flash.enabled).toBe(false);
    expect(r.deltaHitPercent).toBe(0);
    a.lightActivated = true;
    expect(compareOwnedRunes(build, c, catalog, s)[0].complete).toBe(false);
    a.flashUptime = 50;
    expect(
      compareOwnedRunes(build, c, catalog, s)[0].build!.flash.enabled,
    ).toBe(true);
  });
  it("ranks typed contributions without changing the real character", () => {
    const a = newOwnedRune(104, "original"),
      b = newOwnedRune(104, "better");
    a.verifiedStats = true;
    b.verifiedStats = true;
    b.contribution.critDamage = 100;
    const build = defaultBuild(),
      before = JSON.stringify(build),
      s = { ...emptyRuneStore(), pieces: [a, b], currentId: a.id };
    const rows = compareOwnedRunes(build, c, catalog, s);
    expect(rows[0].piece.id).toBe(b.id);
    expect(rows[0].deltaHitPercent).toBeGreaterThan(0);
    expect(JSON.stringify(build)).toBe(before);
  });
  it("maps supported source units without applying unknown or mismatched elemental properties", () => {
    const attr = {
      attrId: 22,
      rawValue: 0.25,
      isPercentage: true,
      unit: "fraction",
      name: { en: "Crit", th: "" },
    };
    expect(runeAttributeContribution(attr, "Neutral")).toEqual({
      critDamage: 25,
    });
    expect(
      runeAttributeContribution({ ...attr, attrId: 32 }, "Neutral"),
    ).toBeNull();
    expect(
      runeAttributeContribution({ ...attr, attrId: 153 }, "Neutral"),
    ).toBeNull();
    expect(
      runeAttributeContribution({ ...attr, attrId: 153 }, "Shadow"),
    ).toEqual({ elementEnhance: 25 });
  });
});
