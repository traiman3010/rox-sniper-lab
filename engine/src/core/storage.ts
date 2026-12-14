import { z } from "zod";
import { defaultBuild, defaultFlash, emptyDelta, gearSlots } from "./model";
import type { Build, Catalog } from "./types";
import { defaultRuntimeSkillState } from "./skill-mechanics";
import {
  defaultCombatLab,
  defaultSlotConfiguration,
  defaultStatSources,
  cardSlotIds,
} from "./advanced";
import { EFFECT_RULES } from "./effect-rules";
const n = z.number().finite().min(-1e12).max(1e12);
const numberObject = (o: object) =>
  z.object(Object.fromEntries(Object.keys(o).map((k) => [k, n])));
const slot = z.enum([
  "weapon",
  "clothes",
  "cloak",
  "shoes",
  "accessory1",
  "accessory2",
  "talisman",
  "headTop",
  "headMiddle",
  "headLower",
]);
const positive = z.number().finite().min(0).max(1e12);
const percentage = z.number().finite().min(0).max(100);
const skillState = z
  .object({
    enabled: z.boolean(),
    applyPanelStats: z.boolean(),
    allowTooltipDamageModels: z.boolean(),
    activeSkillIds: z.array(z.number().int().nonnegative()).max(100),
    includedInPanelSkillIds: z.array(z.number().int().nonnegative()).max(100),
    finalPhysicalPenetration: positive.nullable(),
    critDamageBonus: positive.nullable(),
    targetHpPercent: percentage,
    targetMaxHp: positive,
    nearbyRelevantEnemies: z.number().int().min(0).max(1000).nullable(),
    fearBreezeStacks: z.number().int().min(0).max(100),
    aceTamerStacks: z.number().int().min(0).max(100),
    focusedShotMarks: z.number().int().min(0).max(100),
    improveConcentrationActive: z.boolean(),
    trueSightActive: z.boolean(),
    windSignActive: z.boolean(),
    elementalArrowEquipped: z.boolean(),
    elementalArrowArrayActive: z.boolean(),
    birdAvailable: z.boolean(),
    wolfFollowing: z.boolean(),
    mounted: z.boolean(),
    hawkRushBombardActive: z.boolean(),
    targetImmobilized: z.boolean(),
    shadowWeaponId: z.number().int(),
    shadowNodeLevels: z.record(
      z.string().max(30),
      z.number().int().min(0).max(100),
    ),
    castsPerSecond: z.record(
      z.string().max(30),
      z.number().finite().min(0).max(1000),
    ),
    targetCount: z.number().int().min(1).max(1000),
  })
  .default(defaultRuntimeSkillState);
const categories = z
  .array(z.enum(["normal", "skill", "bird", "wolf", "extra"]))
  .max(5);
const effectSelection = z.object({
  id: z.enum(EFFECT_RULES.map((r) => r.id) as [string, ...string[]]),
  enabled: z.boolean(),
  improvedLevel: z.number().int().min(0).max(10),
  chancePercent: percentage.optional(),
  cooldownStarts: z.enum(["trigger", "expiry"]).optional(),
  stackExpiry: z.enum(["refresh-all", "individual"]).optional(),
  eligibleCategories: categories.optional(),
  affectedCategories: categories.optional(),
  activationOrder: z.enum(["before-hit", "after-hit"]).optional(),
  cooldownSeconds: z.number().finite().min(0).max(3600).optional(),
  durationSeconds: z.number().finite().min(0).max(3600).optional(),
  maxStacks: z.number().int().min(1).max(1000).optional(),
  coefficientOverrides: z.record(z.string().max(100), n).optional(),
  weaponRefine: z.number().finite().min(0).max(100).optional(),
  facewormRefineCap: z.enum(["weapon-level-10", "ten-increments"]).optional(),
  facewormCoefficient: z.number().finite().min(0).max(100).optional(),
  tenmaElement: z.enum(["Neutral", "Shadow"]).optional(),
  flashDamageBucket: z
    .enum(["independent", "boss-additive", "final-damage"])
    .optional(),
  includeStaticStats: z.boolean().optional(),
  manualIntervals: z
    .array(
      z.object({
        start: positive,
        end: positive,
        stacks: z.number().int().min(1).max(1000),
      }),
    )
    .max(1000)
    .optional(),
  note: z.string().max(1000).optional(),
});
const labState = z
  .object({
    duration: z.number().finite().min(1).max(3600),
    seed: z.number().int().min(0).max(4294967295),
    runs: z.number().int().min(1).max(30),
    targetKind: z.enum(["normal", "MVP", "MINI", "boss"]),
    poisoned: z.boolean(),
    statuses: z.array(z.string().max(100)).max(100),
    shadowEnhance: positive,
    bossStacking: z.enum(["additive", "independent", "highest"]),
    applyToMeasured: z.boolean(),
    enforceLoadout: z.boolean().default(true),
    effects: z.array(effectSelection).max(11),
  })
  .default(defaultCombatLab);
const schema = z.object({
  version: z.literal(1),
  revision: z.literal(2).default(2),
  name: z.string().max(100),
  job: z.number().int(),
  stats: numberObject(defaultBuild().stats),
  delta: numberObject(emptyDelta()),
  targetId: z.string().max(200),
  targetSizeOverride: z
    .enum(["Small", "Medium", "Large"])
    .nullable()
    .default(null),
  attackElement: z.string().max(30),
  bonusElementTarget: z.string().max(30),
  bonusRaceTarget: z.string().max(30),
  bossRule: z.boolean(),
  targetReductionOverride: n.nullable(),
  gear: z.object(
    Object.fromEntries(
      gearSlots.map((s) => [s.id, z.number().int().nonnegative().default(0)]),
    ),
  ),
  effects: z.object({
    mysticStacks: n,
    hurtStacks: n,
    targetDebuffed: z.boolean(),
    vesperStacks: n,
    orbUptime: n,
    staticEquipment: z.boolean(),
  }),
  skillLevels: z.record(z.string().max(30), n),
  combat: z.object({
    precision: z.boolean(),
    precisionUptime: n,
    precisionAttackRate: n,
    falcon: z.boolean(),
    falconChance: n,
    falconModel: z.enum(["measured", "client"]),
    falconHit: n,
    birdCrit: z.boolean(),
    wolf: z.boolean(),
    wolfChance: n,
    wolfHit: n,
    wolfModel: z.enum(["measured", "client"]),
    execute: z.boolean(),
  }),
  cards: z
    .array(
      z.object({
        id: z.number().int(),
        slot,
        propertyLevel: z.number().int().min(1).max(100).default(1),
      }),
    )
    .max(100),
  enchants: z
    .array(
      z.object({
        index: z.number().int().nonnegative(),
        level: n,
        awakening: n,
        enabled: z.boolean(),
      }),
    )
    .max(100),
  extraProcs: z
    .array(
      z.object({
        id: z.string().max(100),
        name: z.string().max(100),
        damage: n,
        rate: n,
        enabled: z.boolean(),
        sourceSkillId: z.number().int().nonnegative().optional(),
        category: z.enum(["skill", "bird", "wolf", "extra"]).optional(),
        element: z.string().max(30).optional(),
      }),
    )
    .max(100),
  flash: z
    .object({
      enabled: z.boolean(),
      mode: z.enum(["active", "average"]),
      uptimeMode: z.enum(["manual", "estimate"]),
      uptime: z.number().finite().min(0).max(100),
      chance: z.union([z.literal(10), z.literal(20)]),
      extraEventsPerSecond: z.number().finite().min(0).max(1e6),
      cooldownStarts: z.enum(["trigger", "expiry"]),
      applyToMeasured: z.boolean(),
    })
    .default(defaultFlash),
  mechanics: skillState,
  lab: labState,
  statSources: z
    .object({
      cards: z.enum(["additional", "included"]),
      enchants: z.enum(["additional", "included"]),
    })
    .default(defaultStatSources),
  slotConfiguration: z
    .object(
      Object.fromEntries(
        gearSlots.map((s) => [
          s.id,
          z
            .object({
              refine: z.number().finite().min(0).max(100),
              openedCardSlots: z.number().int().min(0).max(10),
            })
            .default(() => defaultSlotConfiguration()[s.id]),
        ]),
      ),
    )
    .default(defaultSlotConfiguration),
});
export function parseBuild(value: unknown): Build {
  const b = schema.parse(value) as unknown as Build;
  if (b.stats.atkMultiplier <= 0 || b.stats.increaseDex <= -100)
    throw Error("ATK multiplier / Increase DEX ไม่ถูกต้อง");
  if (
    Object.entries(b.stats).some(
      ([key, v]) => key !== "increaseDex" && v < 0,
    ) ||
    b.stats.critRate > 100
  )
    throw Error("สเตตัสไม่ถูกต้อง");
  for (const [k, max] of [
    ["mysticStacks", 30],
    ["hurtStacks", 10],
    ["vesperStacks", 5],
  ] as const)
    if (
      !Number.isInteger(b.effects[k]) ||
      b.effects[k] < 0 ||
      b.effects[k] > max
    )
      throw Error("จำนวนชั้นไม่ถูกต้อง");
  if (b.effects.orbUptime < 0 || b.effects.orbUptime > 100)
    throw Error("uptime ไม่ถูกต้อง");
  for (const k of ["falconChance", "wolfChance", "precisionUptime"] as const)
    if (b.combat[k] < 0 || b.combat[k] > 100) throw Error("chance ไม่ถูกต้อง");
  for (const k of ["falconHit", "wolfHit", "precisionAttackRate"] as const)
    if (b.combat[k] < 0) throw Error("ดาเมจ / rate ไม่ถูกต้อง");
  if (
    (b.targetReductionOverride !== null && b.targetReductionOverride < 0) ||
    b.extraProcs.some((p) => p.damage < 0 || p.rate < 0) ||
    b.enchants.some(
      (e) =>
        e.level < 0 || e.level > 100 || e.awakening < 0 || e.awakening > 10,
    )
  )
    throw Error("ส่วนเพิ่มไม่ถูกต้อง");
  if (new Set(b.lab.effects.map((e) => e.id)).size !== b.lab.effects.length)
    throw Error("เอฟเฟกต์ซ้ำ");
  if (
    b.lab.effects.some((e) => e.manualIntervals?.some((i) => i.end <= i.start))
  )
    throw Error("ช่วงเวลาบัฟไม่ถูกต้อง");
  return b;
}
/** Invalid loadouts remain editable but their conflicts are made visible. */
export function loadoutWarnings(b: Build, c: Catalog): string[] {
  const warnings: string[] = [];
  for (const slot of gearSlots) {
    const picks = b.cards.filter((p) => p.slot === slot.id);
    const config =
      b.slotConfiguration?.[slot.id] ?? defaultSlotConfiguration()[slot.id];
    if (picks.length && !b.gear[slot.id])
      warnings.push(`${slot.label}: มีการ์ด แต่ยังไม่ได้เลือกอุปกรณ์`);
    if (picks.length > config.openedCardSlots)
      warnings.push(
        `${slot.label}: ใส่การ์ด ${picks.length} ใบ แต่เปิด ${config.openedCardSlots} รู`,
      );
    for (const pick of picks) {
      const card = c.cards.find((x) => x.id === pick.id);
      if (
        card &&
        !card.cardSlots.some((id) => cardSlotIds[slot.id].includes(id))
      )
        warnings.push(`${card.name.en}: ใส่ผิดช่อง ${slot.label}`);
      if (
        card &&
        card.effects.some(
          (e) =>
            e.propertyLevels?.length &&
            !e.propertyLevels.some(
              (p) => p.index === (pick.propertyLevel ?? 1),
            ),
        )
      )
        warnings.push(
          `${card.name.en}: ไม่มีข้อมูล Property ระดับ ${pick.propertyLevel ?? 1}`,
        );
    }
    const equipment = c.equipment.find((e) => e.id === b.gear[slot.id]);
    if (
      equipment &&
      config.openedCardSlots >
        (equipment.cardHoles.maxHoles ?? 0) +
          (equipment.cardHoles.MaxExtraHoles ?? 0)
    )
      warnings.push(
        `${slot.label}: จำนวนรูเกินค่าจาก client ของ ${equipment.name.en}`,
      );
  }
  return warnings;
}
export function validateCatalog(b: Build, c: Catalog): Build {
  if (
    !c.targets.some((t) => t.id === b.targetId) ||
    !c.elements.order.includes(b.attackElement) ||
    !c.elements.order.includes(b.bonusElementTarget) ||
    ![1500, 1510, 1511, 1512, 1513].includes(b.job)
  )
    throw Error("เป้าหมาย / ธาตุ / อาชีพไม่ตรงฐานข้อมูล");
  for (const s of gearSlots) {
    const id = b.gear[s.id];
    if (
      id &&
      !c.equipment.some(
        (e) =>
          e.id === id &&
          (s.types as readonly number[]).includes(e.equipmentType),
      )
    )
      throw Error("อุปกรณ์ผิดช่อง");
  }
  if (
    b.cards.some((p) => !c.cards.some((x) => x.id === p.id)) ||
    b.enchants.some((e) => !c.enchants[e.index]) ||
    b.extraProcs.some(
      (p) =>
        (p.element !== undefined && !c.elements.order.includes(p.element)) ||
        (p.sourceSkillId !== undefined &&
          !c.skills.some((s) => s.id === p.sourceSkillId) &&
          !c.mechanics?.shadowNodes.some((s) => s.id === p.sourceSkillId)),
    )
  )
    throw Error("ไม่พบการ์ด / Enchant");
  for (const [id, lv] of Object.entries(b.skillLevels)) {
    const s = c.skills.find((s) => s.id === Number(id));
    if (!s || !Number.isInteger(lv) || lv < 0 || lv > s.maxLevel)
      throw Error("ระดับสกิลไม่ถูกต้อง");
  }
  if (c.mechanics) {
    for (const [id, lv] of Object.entries(b.mechanics.shadowNodeLevels)) {
      const node = c.mechanics.shadowNodes.find(
        (s) => s.id === Number(id) && s.weaponId === b.mechanics.shadowWeaponId,
      );
      if (!node || lv > node.maxLevel)
        throw Error("ระดับ Shadow ไม่ตรงฐานข้อมูล");
    }
    if (
      [
        ...b.mechanics.activeSkillIds,
        ...b.mechanics.includedInPanelSkillIds,
        ...Object.keys(b.mechanics.castsPerSecond).map(Number),
      ].some(
        (id) =>
          !c.skills.some((s) => s.id === id) &&
          !c.mechanics?.shadowNodes.some((s) => s.id === id),
      )
    )
      throw Error("ไม่พบสกิลในแผนการต่อสู้");
  }
  if (new Set(b.lab.effects.map((e) => e.id)).size !== b.lab.effects.length)
    throw Error("เอฟเฟกต์ซ้ำ");
  if (
    b.lab.effects.some((e) => e.manualIntervals?.some((i) => i.end <= i.start))
  )
    throw Error("ช่วงเวลาบัฟไม่ถูกต้อง");
  return b;
}
export function readBuild(): Build {
  try {
    const s = localStorage.getItem("rox-build-v1");
    return s ? parseBuild(JSON.parse(s)) : defaultBuild();
  } catch {
    return defaultBuild();
  }
}
export function saveBuild(b: Build) {
  localStorage.setItem("rox-build-v1", JSON.stringify(b));
}
