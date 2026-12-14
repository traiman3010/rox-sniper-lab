// Card swaps as raw property deltas, the same unit the Divinity path uses.
// Only a card's static Property attributes are converted. Anything else — typed
// skill effects, unknown star level, card-set membership — is reported as an
// unsupported part so the result is never ranked as complete.
import type { GameCard } from "../core/types";
import type { CharacterPreset, CapturedGear } from "../core/character-profile";
import { profileName } from "../core/character-profile";
import { EFFECT_RULES } from "../core/effect-rules";
import type { LabData } from "./engine";

export interface CardSwap {
  /** Gear slot number (CapturedGear.slot). */
  slot: number;
  /** Index in [...gear.cards, ...gear.extraCards]. */
  position: number;
  /** New card id; 0 = empty socket. */
  id: number;
}

export const gearCards = (g: CapturedGear) => [...g.cards, ...g.extraCards];

const setMembers = new Map<number, string>();
for (const rule of EFFECT_RULES)
  for (const m of rule.members ?? [])
    if (typeof m === "object") setMembers.set(m.id, rule.label);

export interface CardStatic {
  attrs: Record<number, number>;
  unsupported: string[];
}

/** Static stats of one card plus the parts this model cannot convert. */
export function cardStatic(card: GameCard | undefined, id: number): CardStatic {
  const unsupported: string[] = [];
  const attrs: Record<number, number> = {};
  if (!id) return { attrs, unsupported };
  if (!card) return { attrs, unsupported: [`การ์ด ${id}: ไม่มีในแค็ตตาล็อก`] };
  const name = profileName(card.name, id);
  for (const effect of card.effects) {
    if (effect.type !== "Property") {
      unsupported.push(`${name}: เอฟเฟคชนิด ${effect.type} ยังไม่แปลงเป็นดาเมจ`);
      continue;
    }
    const levels = effect.propertyLevels ?? [];
    if (!levels.length) {
      unsupported.push(`${name}: ไม่มีค่าสแตทในแค็ตตาล็อก`);
      continue;
    }
    if (
      levels.length > 1 &&
      new Set(levels.map((l) => JSON.stringify(l.attributes))).size > 1
    )
      unsupported.push(
        `${name}: มีหลายระดับดาว ระบบไม่ทราบดาวของใบที่ใส่ จึงใช้ระดับแรกและไม่จัดอันดับ`,
      );
    for (const a of levels[0].attributes)
      attrs[a.attrId] = (attrs[a.attrId] ?? 0) + a.value;
  }
  if (card.setRequirements?.length)
    unsupported.push(`${name}: เป็นส่วนของเซตการ์ด โบนัสเซตยังไม่รวม`);
  const set = setMembers.get(id);
  if (set) unsupported.push(`${name}: เป็นสมาชิกเซต ${set} ผลเซตยังไม่คำนวณใหม่`);
  return { attrs, unsupported };
}

export function cardRawDelta(
  data: LabData,
  preset: CharacterPreset,
  swaps: readonly CardSwap[],
) {
  const rawDelta: Record<number, number> = {};
  const notes: string[] = [];
  const unsupported: string[] = [];
  const seen = new Set<string>();
  for (const s of swaps) {
    const key = `${s.slot}:${s.position}`;
    if (seen.has(key)) throw Error("เปลี่ยนการ์ดช่องเดียวกันซ้ำ");
    seen.add(key);
    const gear = preset.gear.find((g) => g.slot === s.slot);
    const old = gear && gearCards(gear)[s.position];
    if (!gear || !old) throw Error("ช่องการ์ดไม่ตรงอุปกรณ์");
    if (old.id === s.id) continue;
    const next = data.cards.get(s.id);
    if (s.id && !next?.cardSlots.includes(s.slot))
      throw Error(`${profileName(next?.name, s.id)} ใส่ช่อง ${gear.slotName} ไม่ได้`);
    const a = cardStatic(data.cards.get(old.id), old.id),
      b = cardStatic(next, s.id);
    for (const [id, n] of Object.entries(a.attrs))
      rawDelta[+id] = (rawDelta[+id] ?? 0) - n;
    for (const [id, n] of Object.entries(b.attrs))
      rawDelta[+id] = (rawDelta[+id] ?? 0) + n;
    unsupported.push(...a.unsupported, ...b.unsupported);
    notes.push(
      `การ์ด ${gear.slotName}: ${profileName(old.name, old.id)} → ${s.id ? profileName(next?.name, s.id) : "ว่าง"} · คิดเฉพาะสแตทคงที่ของการ์ด`,
    );
  }
  for (const id of Object.keys(rawDelta))
    if (Math.abs(rawDelta[+id]) < 1e-9) delete rawDelta[+id];
  return { rawDelta, notes: [...notes, ...unsupported], unsupported };
}
