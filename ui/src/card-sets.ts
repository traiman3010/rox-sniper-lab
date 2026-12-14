// Card sets from the cards equipped in the web (owner, 14 Dec 2026: wear the whole set and its
// effect appears; take one card off and it is gone). Sets come from catalog.sets (members are
// alternatives per slot: inner arrays). Damage rules are a short hand-written table; every other
// set is shown as text only. No damage formulas here: the engine models the effects.
import type { BuildInput, Card, Catalog, CombatEffects } from "./types";

/** How a complete set reaches the damage. */
export type SetModel =
  | { kind: "combat"; key: "tender" | "faceworm" | "alien"; note: string }
  | { kind: "bossSet"; short: string; enhance: number; note: string }
  | { kind: "cecil"; note: string }
  | { kind: "seeThrough"; note: string }
  /** Permanent stats while the set is complete: [property id, value] in catalog units. */
  | { kind: "static"; stats: [number, number][]; note: string }
  | { kind: "none"; note: string };

const BOSS_NOTE = "ดาเมจต่อ MVP/Mini/Boss ×1.20 นาน 10 วิ CD 20 วิ ติด 10% (คิดเฉลี่ยตามเวลาที่ติด)";
export const SET_MODELS: Record<string, SetModel> = {
  "10109025": { kind: "combat", key: "tender", note: "Tender: Crit DMG +200% 10 วิ ทุก 20 วิ (วัดแล้ว)" },
  "10109008": { kind: "combat", key: "faceworm", note: "ฮิตเสริม Neutral ตามตีบวกอาวุธ (วัดแล้ว)" },
  "10107032": { kind: "combat", key: "alien", note: "ดาเมจต่อ MVP/Mini/Boss ×1.20 10 วิ CD 20 วิ ติด 3% (วัดที่หุ่น ×1.20)" },
  "10109055": { kind: "bossSet", short: "Atlas", enhance: 0, note: `${BOSS_NOTE} · Wind/Holy Enhance +75% ไม่ช่วยลูกธนู Neutral` },
  "10109056": { kind: "bossSet", short: "Dr. Tenma", enhance: 75, note: `${BOSS_NOTE} + Neutral Enhance +75% ในช่วงเดียวกัน` },
  "10109065": { kind: "bossSet", short: "Sweet · Hello Kitty", enhance: 0, note: `${BOSS_NOTE} · Fire/Shadow Enhance ไม่ช่วยลูกธนู Neutral` },
  "10109066": { kind: "bossSet", short: "Sweetheart Cinnamoroll", enhance: 0, note: `${BOSS_NOTE} · Holy/Poison Enhance ไม่ช่วยลูกธนู Neutral` },
  "10109067": { kind: "bossSet", short: "Lively Cinnamoroll", enhance: 0, note: `${BOSS_NOTE} · Fire/Ghost Enhance ไม่ช่วยลูกธนู Neutral` },
  "10109014": { kind: "bossSet", short: "Conqueror", enhance: 0, note: "หลัง proc: ดาเมจต่อ MVP/Mini ×1.20 10 วิ (ดาเมจ Tensho Honretsu 2400% ยังไม่คิด)" },
  "10109042": { kind: "cecil", note: "Hunting Pulse: ×1.30 เฉพาะฮิตที่ไม่คริ (Double Strafe / Focused Shot ที่กดใช้) 12 วิ 1 ครั้ง/20 วิ ติด 5% · ตีธรรมดา/เหยี่ยวคริเสมอจึงไม่ได้" },
  "10109010": { kind: "static", stats: [[71, 35], [72, 35]], note: "Final P.DMG/M.DMG Bonus +35% ถาวร" },
  // Christmas 2026 headgear cards (client 4.3.2.261202.2+): one-card "sets" carrying See Through.
  "10109068": { kind: "seeThrough", note: "See Through: ไม่สนใจ Final DMG RED 10% + ดาเมจกายภาพต่อบอส +1%/ฮิต สูงสุด 10 ชั้น (เต็มใน ~2 วิ) 10 วิ 1 ครั้ง/20 วิ ติด 20%" },
  "10109070": { kind: "seeThrough", note: "See Through: ไม่สนใจ Final DMG RED 10% + ดาเมจกายภาพต่อบอส +1%/ฮิต สูงสุด 10 ชั้น (เต็มใน ~2 วิ) 10 วิ 1 ครั้ง/20 วิ ติด 20%" },
  "10109069": { kind: "none", note: "See Through แบบเวท (M.DMG) ไม่มีผลกับ Wind Hawk" },
  "10109071": { kind: "none", note: "See Through แบบเวท (M.DMG) ไม่มีผลกับ Wind Hawk" },
};

export interface SetMember {
  /** Alternative card ids for this member. */
  ids: number[];
  name: string;
  worn: boolean;
}
export interface CardSetStatus {
  id: string;
  name: string;
  need: number;
  have: number;
  complete: boolean;
  members: SetMember[];
  bonus: string;
  model: SetModel;
  /** true: the engine counts it in damage (or stats); false: text only. */
  counted: boolean;
}

const cardIds = (b: BuildInput) => new Set(b.gear.flatMap((g) => g.cards.map((c) => c.id)).filter(Boolean));
let cardSetIds: { catalog: Catalog; ids: string[] } | undefined;
/** Set ids whose members are all cards (the rest of catalog.sets are equipment sets). */
function cardSets(catalog: Catalog): string[] {
  if (cardSetIds?.catalog === catalog) return cardSetIds.ids;
  const known = new Set(catalog.cards.map((c) => c.id));
  const ids = Object.keys(catalog.sets).filter((k) => {
    const m = catalog.sets[k].members.flat();
    return m.length > 0 && m.every((i) => known.has(i));
  });
  cardSetIds = { catalog, ids };
  return ids;
}

/** Every card set touched by the equipped cards: complete first, then partial (most worn first). */
export function cardSetStatus(build: BuildInput, catalog: Catalog): CardSetStatus[] {
  const worn = cardIds(build);
  const name = new Map(catalog.cards.map((c) => [c.id, c.name]));
  const out: CardSetStatus[] = [];
  for (const id of cardSets(catalog)) {
    const s = catalog.sets[id];
    const members = s.members.map((ids) => ({
      ids,
      name: ids.map((i) => name.get(i) ?? `การ์ด ${i}`).join(" / "),
      worn: ids.some((i) => worn.has(i)),
    }));
    const have = members.filter((m) => m.worn).length;
    if (!have) continue;
    const need = Math.min(...(s.bonuses.length ? s.bonuses.map((b) => b.need) : [members.length]));
    const model = SET_MODELS[id] ?? { kind: "none", note: "ยังไม่ได้คิดในดาเมจ (แสดงข้อความเท่านั้น)" };
    out.push({
      id,
      name: s.name,
      need,
      have,
      complete: have >= need,
      members,
      bonus: s.bonuses.map((b) => b.description).join("\n"),
      model,
      counted: model.kind !== "none",
    });
  }
  return out.sort((a, b) => +b.complete - +a.complete || b.have / b.need - a.have / a.need || a.name.localeCompare(b.name));
}

/** A card whose only extra is set membership in sets the engine counts (no own effect text). */
export const setsModelled = (c: Card) =>
  !c.description.trim() &&
  c.levels.length > 0 &&
  c.setIds.length > 0 &&
  c.setIds.every((id) => (SET_MODELS[String(id)]?.kind ?? "none") !== "none");

export const completeSets =(build: BuildInput, catalog: Catalog) =>
  cardSetStatus(build, catalog).filter((s) => s.complete);

/** Sets that turn on or off between two builds (for the card-swap notice). */
export function setChanges(before: BuildInput, after: BuildInput, catalog: Catalog) {
  const a = new Set(completeSets(before, catalog).map((s) => s.id));
  const b = completeSets(after, catalog);
  const bIds = new Set(b.map((s) => s.id));
  return {
    gained: b.filter((s) => !a.has(s.id)),
    lost: completeSets(before, catalog).filter((s) => !bIds.has(s.id)),
  };
}

/** Combat flags implied by the complete card sets (merged into defaultCombat). */
export function setCombat(build: BuildInput, catalog: Catalog): Partial<CombatEffects> {
  const done = completeSets(build, catalog);
  const has = (key: string) => done.some((s) => s.model.kind === "combat" && s.model.key === key);
  // Boss +20% of different Day/Night sets does not stack: take the best one (Dr. Tenma adds Enhance).
  const boss = done
    .map((s) => s.model)
    .filter((m): m is Extract<SetModel, { kind: "bossSet" }> => m.kind === "bossSet")
    .sort((x, y) => y.enhance - x.enhance)[0];
  return {
    tender: has("tender"),
    faceworm: has("faceworm"),
    alien: has("alien"),
    bossSet: boss?.short ?? "",
    bossSetEnhance: boss?.enhance ?? 0,
    cecil: done.some((s) => s.model.kind === "cecil"),
    seeThrough: done.some((s) => s.model.kind === "seeThrough"),
  };
}

/** Permanent stats of complete sets, [property id, value] (added to the gear totals). */
export function setStaticStats(build: BuildInput, catalog: Catalog): [number, number][] {
  return completeSets(build, catalog).flatMap((s) => (s.model.kind === "static" ? s.model.stats : []));
}
