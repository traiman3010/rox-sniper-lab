import type { Build,CardPick,Catalog } from "./types";
import { effectRule,type EffectId } from "./effect-rules";
import { gearSlots } from "./model";
import { cardSlotIds } from "./advanced";

/** Atomic fill: never replaces existing cards or silently opens paid/locked slots. */
export function fillCardSet(b:Build,c:Catalog,id:EffectId): {cards:CardPick[];error:string|null} {
  const cards = b.cards.map((p) => ({...p})), members = effectRule(id).members;
  if (!members) return {cards,error:"รายการนี้ไม่ใช่เซตการ์ด"};
  for (const member of members) {
    let missing = member.count - cards.filter((p) => p.id === member.id).length;
    const card = c.cards.find((p) => p.id === member.id);
    if (!card) return {cards:b.cards,error:`ไม่พบ ${member.name} ในฐานข้อมูล`};
    while (missing-- > 0) {
      const slot = gearSlots.find((slot) => b.gear[slot.id] && card.cardSlots.some((id) => cardSlotIds[slot.id].includes(id)) && cards.filter((p) => p.slot === slot.id).length < b.slotConfiguration[slot.id].openedCardSlots);
      if (!slot) return {cards:b.cards,error:`ไม่มีรูที่เปิดและว่างสำหรับ ${member.name} · เลือกอุปกรณ์และจำนวนรูจริงก่อน หรือจัดการ์ดด้วยตนเอง`};
      cards.push({id:member.id,slot:slot.id,propertyLevel:1});
    }
  }
  return {cards,error:null};
}
