// Builds ../data/preview-catalog.json from public definitions and the read-only captured build.
// No final stat projection or damage calculation is performed.
import fs from "node:fs";
import { convertPreset } from "./src/presets.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../.."),
  data = path.resolve(here, "../data"),
  source = path.join(
    root,
    "research/item-system-research-20261020/public-snapshot",
  );
const read = (n) =>
  JSON.parse(fs.readFileSync(path.join(source, n + ".json"), "utf8"));
const props = read("props"),
  all = read("equip"),
  icons = JSON.parse(
    fs.readFileSync(path.join(data, "icons/index.json"), "utf8"),
  );
const property = ([id, value]) => ({
  id,
  value,
  name: props[id]?.en || props[id]?.n || String(id),
  percentage: !!props[id]?.pct,
});
const exText = (x) => {
  let i = 0;
  return String(x.txt ?? "").replace(
    /\[\s*([+\-]?\d+(?:\.\d+)?)\s*(%?)\s*\]/g,
    (old, _n, pct) =>
      x.val?.[i] == null ? (i++, old) : `[${x.val[i++]}${pct}]`,
  );
};
const profile = JSON.parse(
  fs.readFileSync(
    path.join(data, "local-character.json"),
    "utf8",
  ),
);
const captured = profile.presets.find((x) => x.size === "Large");
const items = all
  .filter(
    (e) =>
      (e.jobs === "all" || e.jobs?.includes(1513)) &&
      (e.slot !== "weapon" || [305, 307].includes(e.type)),
  )
  .map((e) => ({
    id: e.id,
    name: e.n,
    family: e.fam || ((e.tier ?? 0) > 0 ? e.n.replace(/\s+[IVX]+$/, "") : e.n),
    tier: e.tier ?? 0,
    slot: e.slot,
    type: e.type,
    quality: e.q,
    level: Math.max(e.lv ?? 0, e.pl ?? 0),
    two: !!e.two,
    base: (e.base ?? []).map(property),
    refineId: e.ref ?? null,
    upgradeId: e.str ?? null,
    enchantGroup: e.ench ?? null,
    cardSlots: e.sl ?? [],
    maxHoles: e.maxh ?? 0,
    effects: (e.ex ?? []).map(exText).filter(Boolean),
    setIds: e.suit ?? [],
    verified: "unverified",
    icon: icons.e[e.id] ?? e.dup?.map((id) => icons.e[id]).find(Boolean),
  }));
const cards = read("cards").map((c) => ({
  id: c.id,
  name: c.n,
  slots: c.cs ?? [],
  quality: c.q,
  levels: (c.lv ?? []).map((v) => v.map(property)),
  description: c.txt ?? "",
  setIds: c.suits ?? (c.suit ? [c.suit] : []),
  icon: icons.c[c.id],
}));
// Cards newer than the 20 Oct snapshot, read from client tables (see the file's note).
const extra = JSON.parse(
  fs.readFileSync(path.join(data, "cards-extra-20261214.json"), "utf8"),
);
const knownCards = new Set(cards.map((c) => c.id));
for (const c of extra.cards)
  if (!knownCards.has(c.id))
    cards.push({
      id: c.id,
      name: c.n,
      slots: c.cs,
      quality: c.q,
      levels: c.lv.map((v) => v.map(property)),
      description: "",
      setIds: c.suits ?? [],
      icon: icons.c[c.id],
    });
const suits = { ...extra.suits, ...read("suits") };
const enchants = read("enchant");
const localEnchants = JSON.parse(
  fs.readFileSync(
    path.join(data, "workbench-enchants.json"),
    "utf8",
  ),
).entries;
const anchor = JSON.parse(
  fs.readFileSync(
    path.join(data, "multiplier-anchor.json"),
    "utf8",
  ),
).model;
const measurements = JSON.parse(
  fs.readFileSync(
    path.join(data, "preset-measurements.json"),
    "utf8",
  ),
).rows;
const presets = profile.presets.map((raw) => {
  const p = convertPreset(
    raw,
    {
      items,
      projection: {
        ...anchor,
        source: "multiplier-anchor.json · 14 Oct 2026",
        wargPatkPercent: 50,
        intBucket: 1,
        enchantTier: 0,
      },
    },
    localEnchants,
  );
  const measured = measurements.find(
    (m) => m.size === raw.size && m.baselineTimestampUtc === raw.timestampUtc,
  );
  if (measured)
    p.projection = {
      ...p.projection,
      atkBucket: measured.atkBucket,
      dexBucket: measured.dexBucket,
      dexAtkCoefficient: measured.dexAtkCoefficient,
      source: `preset-measurements.json · ${raw.timestampUtc}; delta projection approx`,
    };
  return p;
});
const large = presets.find((p) => p.id === "Large");
const bundle = {
  characterUid: String(profile.characterUid),
  presets,
  projection: large.projection,
  items,
  cards,
  libraries: Object.entries(enchants).map(([id, v]) => ({
    id: +id,
    city: v.city,
    group: v.grp,
    slots: v.slots.map((s) => ({
      attrs: s.attrs.map((a) => ({
        propertyId: a.p,
        name: props[a.p]?.en || props[a.p]?.n || String(a.p),
        percentage: !!props[a.p]?.pct,
        values: a.v,
      })),
    })),
  })),
  properties: Object.fromEntries(
    Object.entries(props).map(([id, p]) => [
      id,
      { name: p.en || p.n, percentage: !!p.pct },
    ]),
  ),
  // The swap page picks the newest measurement of a preset's size when its own
  // baseline was never measured (equipment-stats.ts activeProjection).
  measurements: measurements.map((m) => ({
    size: m.size,
    presetName: m.presetName,
    baselineTimestampUtc: m.baselineTimestampUtc,
    dexBucket: m.dexBucket,
    atkBucket: m.atkBucket,
    dexAtkCoefficient: m.dexAtkCoefficient,
    ...(m.itemPercent ? { itemPercent: m.itemPercent } : {}),
  })),
  refineTables: read("refine"),
  upgradeTables: read("upgrade"),
  // Same tiers as data_adventure_resonate in 4.3.2.261211.2 (checked 14 Dec 2026).
  awakening: Object.fromEntries(
    ["upgrade", "refine"].map((k) => [
      k,
      read("awaken")[k].map(({ times, tp, extra }) => ({ times, tp, extra })),
    ]),
  ),
  sets: Object.fromEntries(
    Object.entries(suits).map(([id, s]) => [
      id,
      {
        name: s.n,
        members: s.parts.map((x) => (Array.isArray(x) ? x : [x])),
        bonuses: s.bonus.map((b) => ({ need: b.need, description: b.txt })),
      },
    ]),
  ),
  baseline: large.baseline,
  targets: [
    { id: "Phreeoni:160", name: "Phreeoni Lv.160 · ใหญ่" },
    { id: "Doppelganger:160", name: "Doppelganger Lv.160 · กลาง" },
    { id: "Mistress:160", name: "Mistress Lv.160 · เล็ก" },
  ],
  buffs: [
    {
      id: "improve",
      label: "Improve Concentration",
      description: "ใช้บัฟ Improve Concentration ในชุดทดลอง",
    },
    {
      id: "trueSight",
      label: "True Sight",
      description: "ใช้บัฟ True Sight ในชุดทดลอง",
    },
    {
      id: "array",
      label: "Elemental Arrow Array",
      description: "ใช้บัฟ Elemental Arrow Array ในชุดทดลอง",
    },
    {
      id: "precision",
      label: "Precision Shot",
      description: "ใช้รูปแบบการโจมตี Precision Shot",
    },
    {
      id: "spooky",
      label: "Spooky Lamp",
      description: "ใช้สกิลสปิริต Spooky Lamp",
    },
  ],
  spriteColumns: icons.cols || 32,
  origin: "ROX Stat Lab · public catalog snapshot 20 Oct 2026",
};
fs.writeFileSync(
  path.join(data, "preview-catalog.json"),
  JSON.stringify(bundle),
);
// Engine inputs are read in place from the shared ../data folder; nothing is copied.
console.log(
  JSON.stringify({
    items: items.length,
    cards: cards.length,
    presets: presets.map((p) => ({
      id: p.id,
      gear: p.baseline.build.gear.length,
    })),
    catalogBytes: fs.statSync(path.join(data, "preview-catalog.json"))
      .size,
  }),
);
