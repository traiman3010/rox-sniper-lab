// What changed between the current baseline profile and a freshly read one,
// for the user to review before it becomes the new baseline.
import type { CharacterReview, CharacterPreset } from "../core/character-profile";
import { profileName } from "../core/character-profile";

export interface DiffLine {
  group: "สแตท" | "อุปกรณ์" | "การ์ด" | "Enchant" | "Divinity" | "สกิล" | "คลัง" | "ข้อมูล";
  label: string;
  before: string;
  after: string;
}

const n = (v: number | null | undefined, digits = 2) =>
  v === null || v === undefined
    ? "—"
    : Number(v).toLocaleString("en-US", { maximumFractionDigits: digits });

export function presetDiff(a: CharacterPreset, b: CharacterPreset): DiffLine[] {
  const out: DiffLine[] = [];
  if (a.timestampUtc !== b.timestampUtc)
    out.push({ group: "ข้อมูล", label: "เวลาอ่าน (UTC)", before: a.timestampUtc, after: b.timestampUtc });
  if (a.level !== b.level)
    out.push({ group: "ข้อมูล", label: "Base Lv.", before: n(a.level), after: n(b.level) });
  for (const s of b.stats) {
    const old = a.stats.find((x) => x.id === s.id);
    if (!old || Math.abs(old.value - s.value) > 1e-9)
      out.push({
        group: "สแตท",
        label: profileName(s.name, s.id),
        before: old ? n(old.value) : "—",
        after: n(s.value),
      });
  }
  for (const s of a.stats)
    if (!b.stats.some((x) => x.id === s.id))
      out.push({ group: "สแตท", label: profileName(s.name, s.id), before: n(s.value), after: "—" });
  const slots = new Set([...a.gear, ...b.gear].map((g) => g.slot));
  for (const slot of slots) {
    const x = a.gear.find((g) => g.slot === slot),
      y = b.gear.find((g) => g.slot === slot);
    const name = y?.slotName ?? x?.slotName ?? String(slot);
    const gname = (g?: typeof x) => (g ? `${profileName(g.name, g.id)} +${g.refine ?? "?"} / up ${g.upgrade ?? "?"}` : "—");
    if (gname(x) !== gname(y)) out.push({ group: "อุปกรณ์", label: name, before: gname(x), after: gname(y) });
    const cards = (g?: typeof x) =>
      g ? [...g.cards, ...g.extraCards].map((c) => profileName(c.name, c.id)).join(" / ") || "—" : "—";
    if (cards(x) !== cards(y)) out.push({ group: "การ์ด", label: name, before: cards(x), after: cards(y) });
    const ench = (g?: typeof x) =>
      g?.enchant
        ? (g.enchant.attributes ?? [])
            .map((e) => `${profileName(e.name, e.id)} ${e.level}`)
            .join(" / ")
        : "—";
    if (ench(x) !== ench(y)) out.push({ group: "Enchant", label: name, before: ench(x), after: ench(y) });
  }
  const rune = (p: CharacterPreset, slot: number) => {
    const r = p.runes.find((q) => q.slot === slot);
    return r ? `${profileName(r.name, r.static_id)} +${r.level} (UID ${r.uid})` : "—";
  };
  for (let i = 1; i <= 8; i++)
    if (rune(a, i) !== rune(b, i))
      out.push({ group: "Divinity", label: `ช่อง ${i}`, before: rune(a, i), after: rune(b, i) });
  for (const s of b.skills) {
    const old = a.skills.find((x) => x.id === s.id);
    if (!old || old.level !== s.level)
      out.push({ group: "สกิล", label: profileName(s.name, s.id), before: old ? `Lv.${old.level}` : "—", after: `Lv.${s.level}` });
  }
  for (const s of a.skills)
    if (!b.skills.some((x) => x.id === s.id))
      out.push({ group: "สกิล", label: profileName(s.name, s.id), before: `Lv.${s.level}`, after: "—" });
  return out;
}

export function profileDiff(a: CharacterReview, b: CharacterReview, size: string) {
  if (a.characterUid !== b.characterUid) throw Error("ข้อมูลใหม่เป็นคนละตัวละคร");
  const pa = a.presets.find((p) => p.size === size),
    pb = b.presets.find((p) => p.size === size);
  if (!pa || !pb) throw Error(`ไม่พบพรีเซต ${size}`);
  const lines = presetDiff(pa, pb);
  const owned = (r: CharacterReview) => new Set(r.ownedRunes.map((x) => x.uid));
  const added = b.ownedRunes.filter((r) => !owned(a).has(r.uid));
  const removed = a.ownedRunes.filter((r) => !owned(b).has(r.uid));
  if (added.length || removed.length)
    lines.push({
      group: "คลัง",
      label: "Divinity ในคลัง",
      before: `${a.ownedRunes.length} ชิ้น`,
      after: `${b.ownedRunes.length} ชิ้น (+${added.length} / −${removed.length})`,
    });
  const bag = (r: CharacterReview) =>
    r.bagCards.reduce((m, c) => m + (c.amount ?? 0), 0);
  if (bag(a) !== bag(b))
    lines.push({ group: "คลัง", label: "การ์ดในกระเป๋า (ใบ)", before: n(bag(a)), after: n(bag(b)) });
  const others = b.presets
    .filter((p) => p.size !== size)
    .filter((p) => JSON.stringify(p) !== JSON.stringify(a.presets.find((q) => q.size === p.size)));
  return { lines, otherPresetsChanged: others.map((p) => p.name) };
}
