import type { Build, Catalog, GearSlot } from "./types";
import type { CharacterPreset, CapturedRune } from "./character-profile";
import { profileStat } from "./character-profile";
import type { DivinityCatalog } from "./divinity-comparison";
import { equippedEffect } from "./combat-lab";
import {
  EFFECT_RULES,
  effectCoefficients,
  facewormCoefficient,
  type EffectId,
} from "./effect-rules";
import { WB_ELEMENTS, type ExpectedDamage } from "./large-workbench";
const slotMap: Record<number, GearSlot> = {
  0: "weapon",
  2: "clothes",
  3: "cloak",
  4: "shoes",
  5: "accessory1",
  6: "accessory2",
  7: "headTop",
  8: "headMiddle",
  9: "headLower",
  13: "talisman",
};
export function availableWorkbenchEffects(
  build: Build,
  preset: CharacterPreset,
  catalog: Catalog,
) {
  const bound = structuredClone(build);
  for (const g of preset.gear) {
    const slot = slotMap[g.slot];
    if (!slot) continue;
    bound.gear[slot] = g.id;
    bound.slotConfiguration[slot] = {
      refine: g.refine ?? 0,
      openedCardSlots: g.cards.length + g.extraCards.length,
    };
    for (const c of [...g.cards, ...g.extraCards])
      bound.cards.push({ id: c.id, slot });
  }
  return EFFECT_RULES.filter(
    (r) => !["cat-bell", "greed", "flash"].includes(r.id),
  ).map((rule) => ({
    rule,
    ...equippedEffect(bound, catalog, {
      id: rule.id,
      enabled: true,
      improvedLevel: 0,
    }),
  }));
}
export function applyWorkbenchEffects(
  build: Build,
  preset: CharacterPreset,
  catalog: Catalog,
  selected: CapturedRune[],
  divinity: DivinityCatalog,
  ids: readonly string[],
  elementEnhancements?: readonly number[],
) {
  if (ids.length > 12 || new Set(ids).size !== ids.length)
    throw Error("เอฟเฟคซ้ำหรือมากเกินขอบเขต");
  const out = structuredClone(build),
    notes: string[] = [];
  let multiplier = 1,
    faceworm = 0;
  const enhancements = elementEnhancements
    ? [...elementEnhancements]
    : WB_ELEMENTS.map((_, i) => profileStat(preset, 146 + i) ?? 0);
  if (enhancements.length !== 10 || !enhancements.every(Number.isFinite))
    throw Error("ข้อมูลเสริมแกร่งธาตุต้องครบ10ธาตุและเป็นตัวเลข");
  enhancements[0] = out.stats.neutralEnhance;
  const arrowElement = WB_ELEMENTS.indexOf(out.attackElement);
  if (arrowElement < 0) throw Error("ไม่รู้จักธาตุลูกธนู");
  if (arrowElement !== 0) enhancements[arrowElement] = out.stats.elementEnhance;
  const addEnhancement = (element: string, n: number) => {
    enhancements[WB_ELEMENTS.indexOf(element)] += n;
    if (element === "Neutral") out.stats.neutralEnhance += n;
    if (element === out.attackElement) out.stats.elementEnhance += n;
  };
  const available = availableWorkbenchEffects(build, preset, catalog);
  // Checkbox order is not a timeline. Resolve complete stat windows before
  // evaluating the light. Tenma's snapshot is taken after Mystic full stacks
  // in this explicit active-window scenario, not a claim about server timing.
  for (const id of ids)
    if (id !== "scythe-light" && !available.some((x) => x.rule.id === id))
      throw Error(`ไม่รองรับเอฟเฟค ${id}`);
  const ordered = available
    .filter((x) => ids.includes(x.rule.id))
    .sort(
      (a, b) => Number(a.rule.id === "tenma") - Number(b.rule.id === "tenma"),
    );
  for (const info of ordered) {
    const id = info.rule.id;
    if (!info.complete) {
      notes.push(`${info.rule.label}: ชุดไม่ครบ/ไม่ได้สวม จึงไม่ใช้เอฟเฟค`);
      continue;
    }
    const c = effectCoefficients({
      id: id as EffectId,
      enabled: true,
      improvedLevel: info.level,
    });
    if (id === "mystic") {
      const n = c.neutralEnhancePerStack * 30;
      addEnhancement("Neutral", n);
    }
    if (id === "tiger") out.stats.critDamage += c.critDamageBonusPerStack * 25;
    if (id === "hurt-mind")
      out.stats.finalDamageBonus += c.finalDamageBonusPerStack * 10;
    if (id === "golden-orb")
      out.stats.finalDamageBonus += c.finalDamageBonusPercent;
    if (id === "vesper") {
      const n = (c.attackPercentPerStack * 5) / 100;
      out.stats.patk *= (out.stats.atkMultiplier + n) / out.stats.atkMultiplier;
      out.stats.atkMultiplier += n;
      out.stats.finalDamageBonus += c.finalDamageBonusPerStack * 5;
    }
    if (id === "ultraman" || id === "tenma")
      multiplier *= 1 + c.bossDamagePercent / 100;
    if (id === "tenma") {
      const neutral = enhancements[0],
        shadow = enhancements[7];
      if (neutral === shadow)
        throw Error(
          "Tenma: Neutral/Shadow เท่ากัน ยังไม่มีหลักฐานเลือกธาตุ กรุณาปิดเอฟเฟคนี้ก่อนเทียบ",
        );
      addEnhancement(neutral > shadow ? "Neutral" : "Shadow", 75);
      if (ids.includes("mystic"))
        notes.push(
          "Tenma: สถานการณ์นี้เลือกธาตุหลัง Mystic เต็มชั้น ไม่ได้จำลองลำดับติดบัฟจริง",
        );
    }
    if (id === "faceworm")
      faceworm =
        facewormCoefficient(
          {
            id: "faceworm",
            enabled: true,
            improvedLevel: 0,
            weaponRefine: preset.gear.find((g) => g.slot === 0)?.refine ?? 0,
            facewormRefineCap: "weapon-level-10",
          },
          false,
        ) ?? 0;
    notes.push(
      `${info.rule.label}: รวมช่วงเอฟเฟคทำงาน${info.rule.maxStacks > 1 ? "เต็มชั้น" : ""}ตามค่าตาราง ยังไม่ใช่ค่าเฉลี่ย uptime60วิ`,
    );
  }
  if (ids.includes("scythe-light")) {
    if (
      !selected.some(
        (r) =>
          r.light &&
          divinity.types.find((t) => t.id === r.static_id)?.lightId === 8,
      )
    )
      notes.push("Reaper light: ชุดนี้ไม่มีแสงที่เปิดใช้ จึงไม่เพิ่มโบนัส");
    else {
      const target = catalog.targets.find((t) => t.id === out.targetId);
      if (!target || !WB_ELEMENTS.includes(target.element))
        throw Error("ไม่พบธาตุเป้าหมายสำหรับ Reaper");
      const maximum = Math.max(...enhancements);
      const highest = WB_ELEMENTS.filter(
        (_, i) => Math.abs(enhancements[i] - maximum) < 1e-8,
      );
      const matches = highest.includes(target.element);
      if (matches && highest.length > 1)
        throw Error(
          `Reaper: ธาตุสูงสุดเท่ากัน (${highest.join("/")}) และมีธาตุเป้าหมาย ยังเลือกโบนัสไม่ได้ กรุณาปิดแสงก่อนเทียบ`,
        );
      const n = matches ? 84 : 28;
      out.stats.finalDamageBonus += n;
      notes.push(
        `Reaper light: +${n}% Final DMG เฉพาะช่วงทำงาน10วิ/CD20วิ · ธาตุสูงสุด ${highest.join("/")} หลังผลต่างสแตทและเอฟเฟคที่เลือก; ไม่เฉลี่ย uptime60วิ และไม่บวกโบนัสถาวร5%ซ้ำ`,
      );
    }
  }
  return { build: out, multiplier, faceworm, notes };
}
export function appendFaceworm(
  result: ExpectedDamage,
  coefficient: number,
  element: string,
): ExpectedDamage {
  if (coefficient <= 0 || element !== "Neutral") return result;
  const normal = result.rows.find((r) => r.id === "normal");
  if (!normal) return result;
  const row = {
    id: "effect:faceworm",
    label: "Faceworm Queen · เพิ่มจากยิงธรรมดา",
    hit: normal.hit * coefficient,
    count: normal.count,
    damage: normal.damage * coefficient,
    formula:
      "ดาเมจยิงธรรมดาคริNeutral × สัมประสิทธิ์Faceworm; ไม่รวมPrecision/นก · ใช้เพดานรีไฟน์Lv10เป็นสมมติฐาน",
  };
  return {
    ...result,
    rows: [...result.rows, row],
    total: result.total + row.damage,
  };
}
