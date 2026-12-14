// Builds ../data/divinity-ui.json from divinity-catalog.json and the read-only
// captured character (local-character.json). Compact, display units, NO UIDs:
// rune uids and the character UID are dropped here so nothing reaches the
// artifact build. Stat math stays in src/divinity.ts + equipment-stats.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)),
  data = path.resolve(here, "../data");
const read = (n) => JSON.parse(fs.readFileSync(path.join(data, n), "utf8"));
const cat = read("divinity-catalog.json"),
  profile = read("local-character.json");
// Fractions -> catalog units (21 means 21%), same as preview-catalog properties.
const unit = (a) =>
  Math.round((a.isPercentage ? a.rawValue * 100 : a.rawValue) * 1e6) / 1e6;
const attrs = {};
const rows = (list) =>
  list.map((a) => {
    attrs[a.attrId] ??= { name: a.name?.en || String(a.attrId), pct: !!a.isPercentage };
    return [a.attrId, unit(a)];
  });
const types = cat.types.map((t) => ({
  id: t.id,
  part: t.part,
  quality: t.quality,
  name: t.name.en,
  labelNum: t.labelNum,
  lightId: t.lightId,
  deputyPool: t.deputyAttributePoolId,
  deputyFirst: t.deputyAttributeFirstNum,
  labels: t.allowedLabelIds ?? [],
}));
const main = Object.fromEntries(
  cat.mainAttributes.map((m) => [
    `${m.part}:${m.quality}:${m.runeLevel}`,
    rows(m.attributes),
  ]),
);
const levels = {};
for (const l of cat.levels) {
  levels[l.quality] ??= { newDeputy: [], light: [], max: 0 };
  const q = levels[l.quality];
  q.max = Math.max(q.max, l.runeLevel);
  if (l.isNewDeputyAttribute) q.newDeputy.push(l.runeLevel);
  if (l.isUnlockLight) q.light.push(l.runeLevel);
}
const deputies = {};
for (const d of cat.deputyAttributes)
  (deputies[d.poolId] ??= []).push({ id: d.id, attrs: rows(d.attributes) });
const groupNames = Object.fromEntries(
  cat.suits.map((s) => [s.groupId, s.groupName?.en || s.name.en]),
);
const piece = (r) => ({
  part: r.part,
  typeId: r.static_id,
  level: r.level,
  deputyIds: r.deputyAttributeIds,
  labels: r.labels,
  light: !!r.light,
});
const out = {
  format: "divinity-ui-v1",
  baseline: cat.baseline,
  source:
    "divinity-catalog.json + local-character.json (read-only); rune/character UIDs removed",
  attrs,
  types,
  main,
  levels,
  deputies,
  labels: cat.labels.map((l) => ({
    id: l.id,
    name: l.name.en,
    group: l.groupId,
    description: l.description.en,
  })),
  groups: groupNames,
  suits: cat.suits.map((s) => ({
    group: s.groupId,
    need: s.needNum,
    description: s.description.en.replace(/\\"/g, '"'),
  })),
  lights: cat.lights.map((l) => ({
    id: l.id,
    name: l.name.en,
    tooltip: l.tooltip.en,
  })),
  captured: profile.presets.map((p) => ({
    size: p.size,
    captured: p.timestampUtc,
    pieces: p.runes.map(piece).sort((a, b) => a.part - b.part),
  })),
  owned: profile.ownedRunes.map(piece),
};
const text = JSON.stringify(out);
if (new RegExp(`"uid"|characterUid|${profile.characterUid}`).test(text))
  throw Error("UID leaked into divinity-ui.json");
fs.writeFileSync(path.join(data, "divinity-ui.json"), text);
console.log(
  JSON.stringify({
    types: types.length,
    captured: out.captured.map((c) => `${c.size}:${c.pieces.length}`),
    owned: out.owned.length,
    bytes: text.length,
  }),
);
