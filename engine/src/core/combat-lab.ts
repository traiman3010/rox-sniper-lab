import type { Build, Catalog, Target } from "./types";
import { calculate, critDamage } from "./damage";
import {
  completedCardEffects,
  effectRule,
  type EffectSelection,
} from "./effect-rules";
import {
  simulateCombatSpread,
  resolveRatioHit,
  type CombatModifiers,
  type CombatSimulationInput,
  type ScheduledComponent,
} from "./combat-simulation";
import { loadoutWarnings } from "./storage";

export function equippedEffect(
  b: Build,
  c: Catalog,
  selection: EffectSelection,
): { complete: boolean; level: number; detail: string } {
  const rule = effectRule(selection.id);
  if (rule.members) {
    const complete = completedCardEffects(b.cards.map((p) => p.id)).includes(
      rule.id,
    );
    return {
      complete,
      level: 0,
      detail: rule.members
        .map(
          (m) =>
            `${m.name} ${b.cards.filter((p) => p.id === m.id).length}/${m.count}`,
        )
        .join(" · "),
    };
  }
  if (selection.id === "vesper") {
    const pieces = [b.gear.clothes, b.gear.cloak, b.gear.shoes].map((id) =>
      c.equipment.find((e) => e.id === id),
    );
    const common = pieces[0]?.suitIds.find(
      (suit) =>
        ["8137", "8138", "8139"].includes(suit) &&
        pieces.every((p) => p?.suitIds.includes(suit)),
    );
    return {
      complete: Boolean(common),
      level: common ? Math.min(...pieces.map((p) => p!.improvedLevel)) : 0,
      detail: common
        ? `Vesper ครบ 3 ชิ้น · Suit ${common}`
        : "ต้องใส่ Vesper ครบ 3 ชิ้นใน Suit เดียวกัน",
    };
  }
  if (rule.equipmentIds) {
    const item = Object.values(b.gear)
      .map((id) => c.equipment.find((e) => e.id === id))
      .find((e) => e && rule.equipmentIds?.includes(e.id));
    return {
      complete: Boolean(item),
      level: item?.improvedLevel ?? 0,
      detail: item?.name.en ?? "ยังไม่ได้ใส่อุปกรณ์ที่ใช้เอฟเฟกต์นี้",
    };
  }
  return { complete: true, level: 0, detail: "Divinity ที่ผู้ใช้เลือก" };
}

/** Build a fresh, unprocced baseline so snapshot controls never duplicate timeline buffs. */
export function combatLabInput(
  b: Build,
  c: Catalog,
): { input: CombatSimulationInput; warnings: string[] } {
  const clean = structuredClone(b);
  clean.effects = {
    ...clean.effects,
    mysticStacks: 0,
    hurtStacks: 0,
    vesperStacks: 0,
    orbUptime: 0,
    staticEquipment: false,
  };
  clean.flash.enabled = false;
  // The scheduler rolls critical hits once per packet. calculate() otherwise
  // averages bird crits before scheduling, losing both the roll and timed Crit DMG.
  clean.combat.birdCrit = false;
  const result = calculate(clean, c);
  const catalogTarget = c.targets.find((t) => t.id === b.targetId);
  if (!catalogTarget) throw Error("ไม่พบเป้าหมาย");
  const target: Target = {
    ...catalogTarget,
    size: b.targetSizeOverride ?? catalogTarget.size,
  };
  const conflicts = loadoutWarnings(b, c);
  const warnings = [
    ...result.warnings,
    ...result.pendingCards.map(
      (card) =>
        `${card}: เอฟเฟกต์ใบเดี่ยวที่ยังไม่รองรับ ไม่รวมใน Timeline; เซตใช้กฎที่เลือกแยก`,
    ),
  ];
  if (b.lab.statuses.includes("debuff"))
    warnings.push(
      "Hurt Mind: ยังไม่ระบุชนิด debuff เลือก Bleed / Stun / Silence หรือ Poison ให้ตรงสถานะจริง",
    );
  const effects = b.lab.effects.map((pick) => {
    const equipped = equippedEffect(b, c, pick);
    if (
      pick.enabled &&
      b.lab.enforceLoadout &&
      (!equipped.complete ||
        (conflicts.length > 0 && effectRule(pick.id).members))
    ) {
      warnings.push(
        `${effectRule(pick.id).label}: ไม่จำลอง เพราะเซตไม่ครบหรือมีข้อขัดแย้งของช่องการ์ด`,
      );
      return { ...pick, enabled: false };
    }
    return {
      ...pick,
      improvedLevel: b.lab.enforceLoadout ? equipped.level : pick.improvedLevel,
      ...(pick.id === "faceworm"
        ? { weaponRefine: b.slotConfiguration.weapon.refine }
        : {}),
    };
  });
  if (!b.lab.enforceLoadout)
    warnings.push("โหมดสมมติ: เอฟเฟกต์อาจอยู่ร่วมกันไม่ได้ในช่องการ์ดจริง");
  warnings.push(
    "หน้าจำลองเริ่มโดยไม่มีบัฟติดเวลา: ไม่ใช้ชั้น Mystic / Hurt / Vesper, Orb uptime หรือ Flash จากหน้าคำนวณ ต้องเปิดเอฟเฟกต์ในหน้านี้",
  );
  const normal = result.components.find((p) => p.id === "normal")!;
  const criticalChance = b.stats.critRate;
  const critMultiplier = Math.max(
    0,
    (b.stats.critDamage + result.delta.critDamage - b.stats.critReduction) /
      100,
  );
  const clientSummonIds = new Set<string>();
  const components: ScheduledComponent[] = result.components
    .filter((p) => p.id !== "normal")
    .map((p, i) => {
      const isPrecision = p.id === "precision";
      const measured = p.modeled === false;
      const clientBird =
        p.id === "bird" && !measured && b.combat.falconModel === "client";
      const clientWolf =
        p.id === "wolf" && !measured && b.combat.wolfModel === "client";
      if ((clientBird || clientWolf) && p.id) clientSummonIds.add(p.id);
      return {
        id: p.id ?? `component:${i}`,
        label: p.name,
        category: p.category ?? "extra",
        hit: isPrecision ? 0 : p.hit,
        ...(isPrecision
          ? { criticalHit: p.criticalHit ?? 0, critChance: criticalChance }
          : clientBird && b.combat.birdCrit
            ? {
                criticalHit: p.hit * critMultiplier,
                critChance: Math.max(0, Math.min(100, criticalChance)),
              }
            : {}),
        rate: p.eventsPerSecond,
        element:
          p.element ??
          (p.category === "bird" || p.category === "wolf"
            ? "Neutral"
            : b.attackElement),
        canTriggerEffects: isPrecision,
        applyDynamicEffects: !measured || b.lab.applyToMeasured,
      };
    });
  for (const component of components) {
    if (component.id === "bird" || component.id === "wolf") {
      component.rate = 0;
      component.triggeredBy = {
        categories: ["normal", "skill"],
        sourceIds: ["normal", "precision"],
        chancePercent:
          component.id === "bird" ? b.combat.falconChance : b.combat.wolfChance,
      };
      warnings.push(
        `${component.label}: โอกาสติดต่อหนึ่งลูกตามค่าที่กรอก; ยังต้องสอบเทียบฮิต Precision และคูลดาวน์ภายใน`,
      );
    }
  }
  if (b.combat.precision)
    warnings.push(
      "Precision ใช้อัตราฮิตเฉลี่ยตาม uptime; ไม่ได้กำหนดช่วงเปิด/ปิดสกิลจริงเป็นรอบ",
    );
  const baseline = {
    critDamageMultiplier: Math.max(
      0.000001,
      (b.stats.critDamage + result.delta.critDamage - b.stats.critReduction) /
        100,
    ),
    atkMultiplier: b.stats.atkMultiplier + result.delta.atkPercent / 100,
    elementEnhancePercent:
      b.stats.neutralEnhance +
      (b.attackElement === "Neutral" ? result.delta.elementEnhance : 0),
    shadowEnhancePercent: b.lab.shadowEnhance,
    finalDamageBonusPercent:
      b.stats.finalDamageBonus +
      result.delta.finalDamageBonus -
      b.stats.finalDamageReduction,
    raceDamagePercent:
      (b.bonusRaceTarget === target.race ? b.stats.bonusRace : 0) +
      result.delta.bonusRace,
    targetElementBonusPercent:
      (b.bonusElementTarget === target.element ? b.stats.bonusElement : 0) +
      result.delta.bonusElement,
  };
  const ignoreSize = b.cards.some((p) =>
    c.cards
      .find((card) => card.id === p.id)
      ?.effects.some((e) => e.typeId === 3),
  );
  const damageBuild = ignoreSize
    ? { ...clean, stats: { ...clean.stats, sizeEnhance: 0 } }
    : clean;
  const delta = ignoreSize ? { ...result.delta, sizeEnhance: 0 } : result.delta;
  // Reuse the provisional client formula, rather than multiplying a DEX/INT
  // bird basis by the character's P.ATK bucket. Cache shared modifier states:
  // many packets (and repeated random runs) see exactly the same timed buffs.
  // This also preserves the Neutral-only delta handling inside calculate().
  const summonStates = new Map<
    string,
    { bird?: number; wolf?: number; critMultiplier: number }
  >();
  const summonState = (m: CombatModifiers, reductionPoints = 0) => {
    const key = [
      m.atkPercent,
      m.neutralEnhance,
      m.finalDamageBonus,
      m.raceDamagePercent,
      m.targetElementBonusPercent,
      m.critDamageBonus,
      reductionPoints,
    ].join("|");
    const saved = summonStates.get(key);
    if (saved) return saved;
    const dynamic = {
      ...clean,
      stats: {
        ...clean.stats,
        neutralEnhance: clean.stats.neutralEnhance + m.neutralEnhance,
        elementEnhance:
          clean.stats.elementEnhance +
          (clean.attackElement === "Neutral" ? m.neutralEnhance : 0),
      },
      delta: {
        ...clean.delta,
        atkPercent: clean.delta.atkPercent + m.atkPercent,
        critDamage: clean.delta.critDamage + m.critDamageBonus,
        finalPhysicalBonus: clean.delta.finalPhysicalBonus + reductionPoints,
        finalDamageBonus: clean.delta.finalDamageBonus + m.finalDamageBonus,
        bonusRace: clean.delta.bonusRace + m.raceDamagePercent,
        bonusElement: clean.delta.bonusElement + m.targetElementBonusPercent,
      },
    };
    const resolved = calculate(dynamic, c);
    const state = {
      bird: resolved.components.find((p) => p.id === "bird")?.hit,
      wolf: resolved.components.find((p) => p.id === "wolf")?.hit,
      critMultiplier: Math.max(
        0,
        (dynamic.stats.critDamage +
          resolved.delta.critDamage -
          dynamic.stats.critReduction) /
          100,
      ),
    };
    summonStates.set(key, state);
    return state;
  };
  const input: CombatSimulationInput = {
    duration: b.lab.duration,
    seed: b.lab.seed,
    attackRate: normal.eventsPerSecond,
    criticalChance,
    normal: {
      nonCriticalHit: b.stats.nonCritHit,
      criticalHit: result.criticalHit,
      element: b.attackElement,
    },
    target: {
      kind: b.lab.targetKind === "boss" ? "Boss" : b.lab.targetKind,
      element: target.element,
      race: target.race,
      size: target.size,
      poisoned: b.lab.poisoned,
      statuses: b.lab.statuses,
    },
    baseline,
    components,
    effects,
    bossStacking: b.lab.bossStacking,
    traceLimit: 2000,
    resolveHit: (event, m) => {
      const reductionPoints =
        event.targetDebuffs?.finalPhysicalReductionPoints ?? 0;
      if (
        event.component.applyDynamicEffects === false ||
        (event.category === "normal" &&
          !event.critical &&
          !b.lab.applyToMeasured)
      ) {
        if (reductionPoints)
          throw Error(
            "ยังปรับ Target Final P.DMG Reduction ให้ฮิตที่วัดไว้ไม่ได้",
          );
        return event.baseHit;
      }
      if (clientSummonIds.has(event.sourceId)) {
        const state = summonState(m, reductionPoints);
        const hit = event.sourceId === "bird" ? state.bird! : state.wolf!;
        return (
          hit *
          (event.critical ? state.critMultiplier : 1) *
          (1 + m.bossDamagePercent / 100) *
          m.independentMultiplier
        );
      }
      if (event.sourceId === "normal" && event.critical) {
        const addedElement =
          event.element === "Neutral"
            ? m.neutralEnhance
            : event.element === "Shadow"
              ? m.shadowEnhance
              : 0;
        const before = critDamage(
          damageBuild,
          c,
          target,
          delta,
          event.element,
          ignoreSize ? 1 : undefined,
        ).hit;
        const after = critDamage(
          damageBuild,
          c,
          target,
          {
            ...delta,
            critDamage: delta.critDamage + m.critDamageBonus,
            finalPhysicalBonus: delta.finalPhysicalBonus + reductionPoints,
            atkPercent: delta.atkPercent + m.atkPercent,
            elementEnhance: delta.elementEnhance + addedElement,
            finalDamageBonus: delta.finalDamageBonus + m.finalDamageBonus,
            bonusRace: delta.bonusRace + m.raceDamagePercent,
            bonusElement: delta.bonusElement + m.targetElementBonusPercent,
          },
          event.element,
          ignoreSize ? 1 : undefined,
        ).hit;
        return (
          (before > 0 ? (event.baseHit * after) / before : after) *
          (1 + m.bossDamagePercent / 100) *
          m.independentMultiplier
        );
      }
      if (reductionPoints)
        throw Error(
          "สกิลนี้ยังไม่มีสูตร Target Final P.DMG Reduction ที่ใช้ได้",
        );
      return resolveRatioHit(event, m, baseline);
    },
  };
  if (clientSummonIds.size)
    warnings.push(
      "นก/Warg จาก client คำนวณสูตรทดลองใหม่ตามบัฟแต่ละช่วง; นกไม่รับ P.ATK% เพราะฐานเป็น DEX/INT, Warg ใช้ P.ATK และสมมติไม่คริ การรับโบนัส Neutral/Final DMG/เผ่า/ธาตุเป้าหมาย/บอสยังต้องสอบเทียบ",
    );
  if (b.combat.birdCrit && clientSummonIds.has("bird"))
    warnings.push(
      "เปิดฉากทดสอบนกคริ: สุ่มคริแยกต่อฮิตด้วย Final Crit ของตัวละคร และใช้ Crit DMG ณ เวลาฮิต; สิทธิ์คริและอัตราครินกยังไม่ยืนยันในเกม",
    );
  if (
    components.some((p) => p.applyDynamicEffects && !clientSummonIds.has(p.id))
  )
    warnings.push(
      "สกิลอื่น/ค่าผลวัดที่เปิดรับบัฟใช้สัดส่วนบัฟทดลองต่อก้อนสเตตัส; ฮิตคริโจมตีธรรมดาคำนวณใหม่จากสูตรครบก้อนรวม Flat P.DMG",
    );
  if (b.lab.applyToMeasured)
    warnings.push(
      "กำลังเพิ่มบัฟให้ค่าดาเมจที่วัด: ต้องเป็นผลที่วัดช่วงไม่มีบัฟเหล่านี้",
    );
  return { input, warnings: [...new Set(warnings)] };
}

export function runCombatLab(b: Build, c: Catalog) {
  const { input, warnings } = combatLabInput(b, c);
  const spread = simulateCombatSpread(input, b.lab.runs);
  return {
    ...spread,
    warnings: [...new Set([...warnings, ...spread.warnings])],
    buildSnapshot: structuredClone(b),
    version: c.meta.version,
  };
}
