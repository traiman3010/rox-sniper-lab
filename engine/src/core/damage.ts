import type {
  Build,
  Catalog,
  Delta,
  Target,
  Factor,
  Attribute,
  DamageResult,
} from "./types";
import { emptyDelta } from "./model";
import { FLASH, flashModel } from "./divinity";
import { loadoutWarnings } from "./storage";
import { evaluateSkillMechanics } from "./skill-mechanics";
const clamp = (x: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, x));
export function elementCounter(
  c: Catalog,
  attack: string,
  target: string,
  boss: boolean,
) {
  const raw = c.elements.table[target]?.[c.elements.order.indexOf(attack)];
  if (raw === undefined) throw Error("ไม่พบตารางธาตุ");
  return (boss && raw > 100 ? 100 + (raw - 100) / 2 : raw) / 100;
}
export function skillFactor(
  c: Catalog,
  id: number,
  level: number,
  order: number,
) {
  return (
    c.skills
      .find((s) => s.id === id)
      ?.factorsByLevel[String(level)]?.find((f) => f.FactorOrder === order)
      ?.FinalFactor ?? 0
  );
}
export function enchantValue(
  e: { perLevel: number; type: string },
  level: number,
  awakening: number,
) {
  const raw = e.perLevel * level * (1 + awakening / 10);
  return ["dex", "patk", "pdb"].includes(e.type) ? raw : raw * 100;
}
export function mergeAttribute(d: Delta, a: Attribute, t: Target) {
  const pp = a.value * 100;
  const ids: Record<number, keyof Delta> = {
    5: "dex",
    10: "patk",
    49: "atkPercent",
    22: "critDamage",
    19: "finalDamageBonus",
    71: "finalPhysicalBonus",
    146: "elementEnhance",
    301: "physicalBonus",
    309: "increaseDex",
    377: "physicalBonusPercent",
  };
  if (ids[a.attrId]) {
    d[ids[a.attrId]] +=
      a.attrId === 5 || a.attrId === 10 || a.attrId === 301 ? a.value : pp;
    return true;
  }
  const races = [
    "Angel",
    "Demon",
    "Formless",
    "Insect",
    "Fish",
    "Demi-Human",
    "Undead",
    "Dragon",
    "Plant",
    "Brute",
  ];
  const elements = [
    "Neutral",
    "Fire",
    "Water",
    "Wind",
    "Earth",
    "Poison",
    "Holy",
    "Shadow",
    "Ghost",
    "Undead",
  ];
  if (a.attrId >= 100 && a.attrId <= 109) {
    if (t.race === races[a.attrId - 100]) d.bonusRace += pp;
    return true;
  }
  if (a.attrId >= 110 && a.attrId <= 119) {
    if (t.element === elements[a.attrId - 110]) d.bonusElement += pp;
    return true;
  }
  if (a.attrId >= 120 && a.attrId <= 122) {
    if (t.size === ["Large", "Medium", "Small"][a.attrId - 120])
      d.sizeEnhance += pp;
    return true;
  }
  // Neutral enhancement is only added for Neutral attacks by the caller.
  return false;
}
export function critDamage(
  b: Build,
  c: Catalog,
  t: Target,
  d: Delta = emptyDelta(),
  element = b.attackElement,
  sizeOverride?: number,
  atkExtra = 0,
): {
  hit: number;
  factors: Factor[];
  patk: number;
  dex: number;
  chain: number;
} {
  const s = b.stats;
  const dexGain =
    d.dex * (1 + (s.increaseDex + d.increaseDex) / 100) +
    (s.dex * d.increaseDex) / (100 + s.increaseDex);
  const dex = s.dex + dexGain;
  const patk =
    (s.patk / s.atkMultiplier + dexGain * 10 + d.patk) *
    (s.atkMultiplier + (d.atkPercent + atkExtra) / 100);
  const crit = (s.critDamage + d.critDamage - s.critReduction) / 100;
  const flat =
    (s.physicalBonus + d.physicalBonus) *
      (1 + (s.physicalBonusPercent + d.physicalBonusPercent) / 100) -
    s.physicalReduction;
  const factors: Factor[] = [
    { name: "Crit", value: crit, detail: "(Crit DMG รวมฐาน − Crit RED) ÷ 100" },
    {
      name: "Final P.DMG",
      value: Math.max(
        0,
        1 +
          (s.finalPhysicalBonus + d.finalPhysicalBonus) / 100 -
          (b.targetReductionOverride ?? t.finalPdmgRed),
      ),
      detail: "1 + โบนัส − Target Final P.DMG RED",
    },
    {
      name: "Element",
      value: Math.max(
        0,
        elementCounter(c, element, t.element, b.bossRule) +
          (s.elementEnhance + d.elementEnhance) / 100,
      ),
      detail: `${element} → ${t.element} + Element Enhancement`,
    },
    {
      name: "Size",
      value: Math.max(
        0,
        (sizeOverride ?? (t.size === "Large" ? 0.75 : 1)) +
          (s.sizeEnhance + d.sizeEnhance) / 100,
      ),
      detail: `${t.size} · Longbow + Size Enhancement`,
    },
    {
      name: "Target element",
      value: Math.max(
        0,
        1 +
          ((b.bonusElementTarget === t.element ? s.bonusElement : 0) +
            d.bonusElement) /
            100,
      ),
      detail: "โบนัสที่ตรงธาตุเป้าหมาย",
    },
    {
      name: "Target race",
      value: Math.max(
        0,
        1 +
          ((b.bonusRaceTarget === t.race ? s.bonusRace : 0) + d.bonusRace) /
            100,
      ),
      detail: "โบนัสที่ตรงเผ่าเป้าหมาย",
    },
    {
      name: "Final DMG",
      value: Math.max(
        0,
        1 +
          (s.finalDamageBonus + d.finalDamageBonus - s.finalDamageReduction) /
            100,
      ),
      detail: "1 + Final DMG Bonus − Target Final DMG RED",
    },
  ];
  const chain = factors.slice(1).reduce((v, f) => v * f.value, 1);
  return {
    hit: Math.max(0, patk * Math.max(0, crit) + flat) * chain,
    factors,
    patk,
    dex,
    chain,
  };
}
export function calculate(b: Build, c: Catalog): DamageResult {
  if (b.stats.atkMultiplier <= 0) throw Error("ATK multiplier ต้องมากกว่า 0");
  if (b.stats.increaseDex <= -100)
    throw Error("Increase DEX ต้องมากกว่า −100%");
  const catalogTarget = c.targets.find((t) => t.id === b.targetId);
  if (!catalogTarget) throw Error("ไม่พบมอนสเตอร์เป้าหมาย");
  const t = {
    ...catalogTarget,
    size: b.targetSizeOverride ?? catalogTarget.size,
  };
  const d = { ...b.delta };
  const warnings: string[] = [],
    pendingCards: string[] = [],
    applied: string[] = [];
  const neutralDelta = { ...emptyDelta() };
  if (
    t.size !== catalogTarget.size &&
    (b.stats.nonCritHit > 0 ||
      (b.combat.falcon && b.combat.falconModel === "measured") ||
      (b.combat.wolf && b.combat.wolfModel === "measured") ||
      b.extraProcs.some((p) => p.enabled))
  )
    warnings.push(
      "เปลี่ยนขนาดเป้าหมาย: ดาเมจที่วัดเองไม่ปรับตามขนาดอัตโนมัติ ต้องใช้ค่าที่วัดกับขนาดนี้",
    );
  let ignoreSize = false;
  const addAttribute = (a: Attribute) => {
    if (a.attrId >= 146 && a.attrId <= 155) {
      const el = c.elements.order[a.attrId - 146];
      if (el === b.attackElement) d.elementEnhance += a.value * 100;
      if (el === "Neutral") neutralDelta.elementEnhance += a.value * 100;
      return true;
    }
    return mergeAttribute(d, a, t);
  };
  for (const pick of b.cards) {
    const card = c.cards.find((x) => x.id === pick.id);
    if (!card) continue;
    const pending = [];
    for (const e of card.effects) {
      if (e.typeId === 1) {
        if (b.statSources?.cards === "included") continue;
        const attrs = e.propertyLevels?.find(
          (p) => p.index === (pick.propertyLevel ?? 1),
        )?.attributes;
        if (!attrs?.length)
          pending.push(`Property ไม่มีค่าระดับ ${pick.propertyLevel ?? 1}`);
        for (const a of attrs ?? [])
          if (!addAttribute(a)) pending.push(a.name.en);
      } else if (e.typeId === 3) ignoreSize = true;
      else pending.push(e.type);
    }
    if (pending.length)
      pendingCards.push(`${card.name.en}: ${[...new Set(pending)].join(", ")}`);
    applied.push(card.name.en);
  }
  for (const pick of b.enchants) {
    if (b.statSources?.enchants === "included") continue;
    if (!pick.enabled) continue;
    const e = c.enchants[pick.index];
    if (!e) continue;
    const keys: Record<string, keyof Delta> = {
      dex: "dex",
      patk: "patk",
      crit: "critDamage",
      fpdb: "finalPhysicalBonus",
      elemEnhance: "elementEnhance",
      bonusSize: "sizeEnhance",
      fdb: "finalDamageBonus",
      pdb: "physicalBonus",
      pdbp: "physicalBonusPercent",
      dexpct: "increaseDex",
      atkpct: "atkPercent",
      bonusElement: "bonusElement",
      bonusRace: "bonusRace",
    };
    if (!keys[e.type]) {
      warnings.push(`Enchant ${e.stat}: ยังไม่รวมในสูตร crit`);
      continue;
    }
    if (e.type === "elemEnhance" && e.target === "Neutral")
      neutralDelta.elementEnhance += enchantValue(
        e,
        pick.level,
        pick.awakening,
      );
    if (
      (e.type === "bonusElement" && e.target !== t.element) ||
      (e.type === "bonusRace" && e.target !== t.race) ||
      (e.type === "bonusSize" && e.target && e.target !== t.size) ||
      (e.type === "elemEnhance" && e.target !== b.attackElement)
    )
      continue;
    d[keys[e.type]] += enchantValue(e, pick.level, pick.awakening);
    applied.push(`${e.city} ${e.stat}`);
  }
  let vesperAtk = 0;
  for (const [slot, eid] of Object.entries(b.gear)) {
    const eq = c.equipment.find((e) => e.id === eid);
    if (!eq) continue;
    for (const pool of eq.exclusiveEffects)
      for (const e of pool.entries) {
        if (e.attribute && b.effects.staticEquipment) addAttribute(e.attribute);
        const tip = e.tooltip;
        if (!tip) continue;
        const value = tip.parameters[0]?.value ?? 0;
        if (tip.skillId === 81501100) {
          const amount =
            value * Math.floor(clamp(b.effects.mysticStacks, 0, 30));
          neutralDelta.elementEnhance += amount;
          if (b.attackElement === "Neutral") d.elementEnhance += amount;
        } else if (tip.skillId === 81503000)
          d.finalDamageBonus +=
            (value * clamp(b.effects.orbUptime, 0, 100)) / 100;
        else if (tip.skillId === 81503400 && b.effects.targetDebuffed)
          d.finalDamageBonus +=
            value * Math.floor(clamp(b.effects.hurtStacks, 0, 10));
        else if (
          tip.skillId === 81600132 &&
          b.effects.staticEquipment &&
          t.element === "Undead"
        )
          d.bonusElement += value;
        else if (
          ![81501100, 81503000, 81503400, 81600132].includes(tip.skillId)
        )
          warnings.push(
            `${eq.name.en}: เอฟเฟกต์สกิลยังไม่รวม (${tip.skillId})`,
          );
      }
    void slot;
  }
  const armors = ["clothes", "cloak", "shoes"].map((s) =>
    c.equipment.find((e) => e.id === b.gear[s as keyof Build["gear"]]),
  );
  const common = armors[0]?.suitIds.find(
    (id) =>
      ["8137", "8138", "8139"].includes(id) &&
      armors.every((e) => e?.suitIds.includes(id)),
  );
  if (common) {
    const k = Math.min(...armors.map((e) => e!.improvedLevel));
    const n = Math.floor(clamp(b.effects.vesperStacks, 0, 5));
    vesperAtk = (3 + 3 * k) * n;
    d.finalDamageBonus += (1.6 + 1.6 * k) * n;
    if (n)
      warnings.push(
        `Vesper ${n} ชั้น: ลดโบนัส MAX HP ${(5 + 5 * k) * n}%; โบนัส ATK ใช้ก้อน P.ATK% ของสูตรอ้างอิง`,
      );
  } else if (b.effects.vesperStacks > 0)
    warnings.push(
      "Vesper ยังไม่ครบ 3 ชิ้นใน suitId เดียวกัน จึงไม่รวมโบนัสเซต",
    );
  const mechanics =
    c.mechanics && b.mechanics?.enabled
      ? evaluateSkillMechanics(b, c.mechanics, b.mechanics, {
          target: t,
          attackEventsPerSecond: b.stats.attackRate,
          dex: critDamage(b, c, t, d).dex,
          int: b.stats.int,
        })
      : undefined;
  if (mechanics) {
    for (const key of Object.keys(d) as (keyof Delta)[])
      d[key] += mechanics.delta[key];
    warnings.push(...mechanics.warnings);
    if (mechanics.targetFinalPhysicalReductionIgnore)
      warnings.push(
        "Improve Concentration: พบ Ignore Final P.DMG RED แต่ยังไม่รวมในสูตรจนกว่าจะยืนยันก้อนโบนัส",
      );
    if (mechanics.pveDamageBonus)
      warnings.push(
        "True Sight: พบโบนัส PvE แต่ยังไม่รวมจนกว่าจะยืนยันการรวมกับโบนัสมอนสเตอร์",
      );
    if (mechanics.windResistanceReduction)
      warnings.push(
        "Wind Sign: พบลด Wind Resistance แต่ยังไม่รวมในตารางธาตุปัจจุบัน",
      );
    if (mechanics.elementalArrowMultiplier !== 1)
      warnings.push(
        "Elemental Arrow: พบตัวคูณเพิ่มเติม แต่ยังไม่รวมจนกว่าจะยืนยันชนิดฮิตที่รับผล",
      );
    if (mechanics.targetMarkMultiplier !== 1)
      warnings.push(
        "Focused Shot: พบตัวคูณ Mark แต่ยังไม่รวมจนกว่าจะยืนยันเงื่อนไขเป้าหมาย",
      );
    applied.push(
      ...mechanics.statContributions
        .filter((s) => !s.excludedAsPanelStat)
        .map((s) => s.name),
    );
  }
  warnings.push(...loadoutWarnings(b, c));
  const birdD = { ...d };
  if (b.attackElement !== "Neutral")
    birdD.elementEnhance = neutralDelta.elementEnhance;
  const birdBuild =
    b.attackElement === "Neutral"
      ? b
      : { ...b, stats: { ...b.stats, elementEnhance: b.stats.neutralEnhance } };
  const damageBuild = ignoreSize
    ? { ...b, stats: { ...b.stats, sizeEnhance: 0 } }
    : b;
  const mainDelta = ignoreSize ? { ...d, sizeEnhance: 0 } : d;
  const main = critDamage(
    damageBuild,
    c,
    t,
    mainDelta,
    b.attackElement,
    ignoreSize ? 1 : undefined,
    vesperAtk,
  );
  const base = critDamage(b, c, t);
  if (ignoreSize)
    warnings.push(
      "Ignore Size: ใช้ตัวคูณขนาด 1 และตัด Size Enhancement ตามคำอธิบายการ์ด; ยังต้องทดสอบกับนก",
    );
  if (b.effects.orbUptime > 0 && b.effects.orbUptime < 100)
    warnings.push(
      "Orb uptime ใช้โบนัสเฉลี่ย; DPS อาจคลาดเคลื่อนถ้าบัฟซ้อนพร้อม Vesper/Hurt Mind",
    );
  const critRate = clamp(b.stats.critRate, 0, 100) / 100;
  if (critRate < 1)
    warnings.push(
      b.stats.nonCritHit > 0
        ? "ฮิตไม่คริใช้ค่าที่วัดเอง; ต้องปรับค่านี้เมื่อเปลี่ยนบิลด์"
        : "ยังไม่มีดาเมจฮิตไม่คริ: DPS แสดงเฉพาะส่วนที่มีข้อมูล",
    );
  let expected = main.hit * critRate + b.stats.nonCritHit * (1 - critRate);
  const aps = Math.max(0, b.stats.attackRate);
  let mainDps = expected * aps;
  let normalEvents = aps,
    precisionEvents = 0,
    precisionHit = 0,
    precisionCriticalHit = 0;
  let events = aps;
  let measuredNonCritDps = b.stats.nonCritHit * (1 - critRate) * aps;
  const precisionLv = b.skillLevels["1512009"] ?? 0;
  if (b.combat.precision && precisionLv === 0)
    warnings.push("Precision Shot ยังไม่ได้เลือกระดับสกิล จึงใช้โจมตีธรรมดา");
  if (b.combat.precision && precisionLv > 0) {
    const u = clamp(b.combat.precisionUptime, 0, 100) / 100;
    const coef = skillFactor(c, 1512009, precisionLv, 2) / 100;
    const pRate = Math.max(0, b.combat.precisionAttackRate);
    // Skill scales the P.ATK term; flat P.DMG remains once per arrow in this provisional model.
    const flat =
      (b.stats.physicalBonus + d.physicalBonus) *
        (1 + (b.stats.physicalBonusPercent + d.physicalBonusPercent) / 100) -
      b.stats.physicalReduction;
    const arrowCritical =
      Math.max(0, main.patk * main.factors[0].value * coef + flat) * main.chain;
    const arrow = arrowCritical * critRate;
    mainDps = expected * aps * (1 - u) + arrow * 3 * pRate * u;
    measuredNonCritDps *= 1 - u;
    events = aps * (1 - u) + 3 * pRate * u;
    normalEvents = aps * (1 - u);
    precisionEvents = 3 * pRate * u;
    precisionHit = arrow;
    precisionCriticalHit = arrowCritical;
    warnings.push(
      "Precision Shot: สมมติ proc แยกต่อหนึ่งลูก; ใช้ attacks/sec ช่วงสกิลที่วัดเอง และฮิตไม่คริของสกิลยังไม่รวม",
    );
  }
  const flash = {
    ...flashModel(b.flash, events),
    criticalWithoutBuff: main.hit,
    criticalWithBuff: main.hit * (1 + FLASH.bonus / 100),
  };
  const measuredMultiplier = b.flash.applyToMeasured ? flash.multiplier : 1;
  expected =
    main.hit * flash.multiplier * critRate +
    b.stats.nonCritHit * measuredMultiplier * (1 - critRate);
  mainDps =
    (mainDps - measuredNonCritDps) * flash.multiplier +
    measuredNonCritDps * measuredMultiplier;
  if (flash.enabled) {
    applied.push("Divinity Flash · Spear of Eternity");
    warnings.push(
      "Flash +84%: ทดลองเป็นตัวคูณ PvE แยก ต้องเทียบกับเกมว่ารวมกับโบนัสมอนสเตอร์อื่นหรือไม่; ห้ามรวมซ้ำในสเตตัสฐาน",
    );
    if (b.flash.mode === "average") {
      warnings.push(
        "Flash เฉลี่ย: สมมติบัฟไม่สัมพันธ์กับบัฟอุปกรณ์อื่น และยิงต่อเนื่อง; ไม่ใช่การจำลองการต่อสู้ทุกวินาที",
      );
      if (b.flash.uptimeMode === "estimate")
        warnings.push(
          "Flash uptime ประมาณจากเหตุการณ์อิสระ: 10%|20%, proc ต่อหนึ่งลูก, ICD เริ่มตอนไหน และนก/หมาป่าทริกเกอร์ได้หรือไม่ยังไม่ยืนยัน",
        );
    }
    if (
      !b.flash.applyToMeasured &&
      (b.stats.nonCritHit > 0 ||
        (b.combat.falcon && b.combat.falconModel === "measured") ||
        (b.combat.wolf && b.combat.wolfModel === "measured") ||
        b.extraProcs.some((p) => p.enabled))
    )
      warnings.push(
        "Flash ไม่เพิ่มดาเมจที่วัดเองในบิลด์นี้ เปิดตัวเลือกเฉพาะเมื่อค่าที่กรอกวัดช่วงไม่มี Flash และเอฟเฟกต์นั้นรับบัฟได้",
      );
  }
  const components: DamageResult["components"] = [
    {
      id: "normal",
      category: "normal",
      modeled: true,
      element: b.attackElement,
      criticalHit: main.hit * flash.multiplier,
      nonCriticalHit: b.stats.nonCritHit * measuredMultiplier,
      name: "โจมตีธรรมดา",
      hit: expected,
      eventsPerSecond: normalEvents,
      dps: expected * normalEvents,
      source: "สูตร crit จาก reference · proc ต่อหนึ่งลูกเป็นสมมติฐาน",
    },
  ];
  if (precisionEvents > 0)
    components.push({
      id: "precision",
      category: "skill",
      modeled: true,
      element: b.attackElement,
      criticalHit: precisionCriticalHit * flash.multiplier,
      name: "Precision Shot · ต่อลูก",
      hit: precisionHit * flash.multiplier,
      eventsPerSecond: precisionEvents,
      dps: precisionHit * flash.multiplier * precisionEvents,
      source: "3 ลูกต่อการโจมตี · ฮิตไม่คริของสกิลยังไม่รวม",
    });
  if (b.combat.falcon) {
    if (b.combat.falconModel === "measured" && b.combat.falconHit === 0)
      warnings.push(
        "เปิดนกแล้ว แต่ยังไม่มีดาเมจนกที่วัด: DPS ยังไม่รวมดาเมจส่วนนี้",
      );
    let hit = b.combat.falconHit;
    let modeled = false;
    const lv = b.skillLevels["1510122"] ?? 0;
    if (b.combat.falconModel === "client" && lv > 0) {
      const crowLv = b.skillLevels["1510124"] ?? 0;
      const crow =
        skillFactor(c, 1510124, crowLv, 1) +
        (Math.max(b.stats.int, main.dex) * skillFactor(c, 1510124, crowLv, 2)) /
          100;
      const hawkLv = b.skillLevels["1513002"] ?? 0;
      const hawk = b.job === 1513 && hawkLv > 0 && main.dex > b.stats.int;
      const birdBase =
        crow +
        Math.pow((hawk ? main.dex : b.stats.int) / 8, 1.8) +
        (hawk ? b.stats.int : main.dex) * 2;
      const coefficient = hawk
        ? skillFactor(c, 1513002, hawkLv, 3)
        : skillFactor(c, 1510122, lv, 1);
      const flat = hawk ? 0 : skillFactor(c, 1510122, lv, 2);
      const bd = critDamage(birdBuild, c, t, birdD, "Neutral", 1, vesperAtk);
      hit =
        (birdBase * coefficient + flat) *
        bd.chain *
        (b.combat.birdCrit
          ? Math.max(0, 1 + (bd.factors[0].value - 1) * critRate)
          : 1);
      modeled = true;
      warnings.push(
        "สูตรนกจาก client ยังต้องสอบเทียบ: Hawk replacement/โบนัสเฉพาะนก/คริติคอลไม่ยืนยัน",
      );
      if (b.attackElement !== "Neutral")
        warnings.push(
          "นกใช้ Neutral: โหมดทดลองไม่ใช้ Element Enhancement ของลูกธาตุอื่นกับนก",
        );
    } else if (b.combat.falconModel === "client")
      warnings.push("Falconry Mastery Lv.0: ยังไม่คำนวณสูตรนก");
    hit *= modeled ? flash.multiplier : measuredMultiplier;
    const frequency = (events * clamp(b.combat.falconChance, 0, 100)) / 100;
    components.push({
      id: "bird",
      category: "bird",
      modeled,
      element: "Neutral",
      name: "Falcon / Hawk",
      hit,
      eventsPerSecond: frequency,
      dps: hit * frequency,
      source:
        b.combat.falconModel === "measured"
          ? "ดาเมจที่วัดเอง + chance ที่ตั้ง"
          : "สูตร tooltip ทดลอง + chance ที่ตั้ง",
    });
  }
  if (b.combat.wolf) {
    if (b.combat.wolfModel === "measured" && b.combat.wolfHit === 0)
      warnings.push(
        "เปิดหมาป่าแล้ว แต่ยังไม่มีดาเมจที่วัด: DPS ยังไม่รวมดาเมจส่วนนี้",
      );
    let hit = b.combat.wolfHit;
    let modeled = false;
    const lv = b.skillLevels["1512004"] ?? 0;
    if (b.combat.wolfModel === "client" && lv === 0)
      warnings.push("Prowling Wolf Lv.0: ยังไม่คำนวณสูตรหมาป่า");
    if (b.combat.wolfModel === "client" && lv > 0) {
      const wd = critDamage(birdBuild, c, t, birdD, "Neutral", 1, vesperAtk);
      const coefficient = skillFactor(c, 1512004, lv, 1) / 100;
      hit =
        wd.patk *
        coefficient *
        wd.chain *
        (b.combat.execute ? 1 + skillFactor(c, 1512004, lv, 2) / 100 : 1);
      modeled = true;
      warnings.push(
        "Warg: สมมติไม่คริและโบนัส execute คูณกับดาเมจ; ยังต้องสอบเทียบ",
      );
    }
    hit *= modeled ? flash.multiplier : measuredMultiplier;
    const frequency = (events * clamp(b.combat.wolfChance, 0, 100)) / 100;
    components.push({
      id: "wolf",
      category: "wolf",
      modeled,
      element: "Neutral",
      name: "Prowling Wolf",
      hit,
      eventsPerSecond: frequency,
      dps: hit * frequency,
      source:
        b.combat.wolfModel === "measured"
          ? "ดาเมจที่วัดเอง + chance ที่ตั้ง"
          : "สูตร tooltip ทดลอง + chance ที่ตั้ง",
    });
  }
  for (const proc of b.extraProcs)
    if (proc.enabled)
      components.push({
        id: `custom:${proc.id}`,
        category: proc.category ?? (proc.sourceSkillId ? "skill" : "extra"),
        modeled: false,
        element: proc.element ?? b.attackElement,
        name: proc.name,
        hit: Math.max(0, proc.damage) * measuredMultiplier,
        eventsPerSecond: Math.max(0, proc.rate),
        dps:
          Math.max(0, proc.damage) *
          Math.max(0, proc.rate) *
          measuredMultiplier,
        source: "ดาเมจและครั้ง/วินาทีที่กำหนดเอง",
      });
  for (const packet of mechanics?.packets ?? []) {
    warnings.push(...packet.warnings);
    if (
      b.extraProcs.some((p) => p.enabled && p.sourceSkillId === packet.skillId)
    ) {
      warnings.push(`${packet.name}: ใช้ดาเมจที่วัดจริงแทนโมเดล จึงไม่บวกซ้ำ`);
      continue;
    }
    if (packet.skillId === 1512009) {
      if (!b.combat.precision)
        warnings.push(
          "Precision: ใช้ตัวเลือกแทนการยิงปกติในหน้า สกิล & นก เพื่อไม่บวกสกิลซ้ำกับโจมตีธรรมดา",
        );
      continue;
    }
    if (
      (packet.skillId === 1510122 && b.combat.falcon) ||
      (packet.skillId === 1512004 && b.combat.wolf)
    )
      continue;
    if (packet.eventsPerSecond === null || packet.eventsPerSecond <= 0)
      continue;
    if (packet.canCrit === null) {
      warnings.push(`${packet.name}: ยังไม่ยืนยันการคริ ใช้แถวผลวัดจริงแทน`);
      continue;
    }
    const packetBuild = {
      ...b,
      stats: {
        ...b.stats,
        elementEnhance:
          packet.element === "Neutral"
            ? b.stats.neutralEnhance
            : packet.element === b.attackElement
              ? b.stats.elementEnhance
              : 0,
      },
    };
    const packetDelta = {
      ...d,
      elementEnhance:
        packet.element === "Neutral"
          ? neutralDelta.elementEnhance
          : packet.element === b.attackElement
            ? d.elementEnhance
            : 0,
    };
    const multiplier = critDamage(
      packetBuild,
      c,
      t,
      packetDelta,
      packet.element,
      packet.ignoreSize ? 1 : undefined,
      vesperAtk,
    );
    const basis =
      packet.basis === "patk" ? multiplier.patk : (packet.basisValue ?? 0);
    let raw = basis * packet.coefficient + packet.flatDamage;
    if (packet.canCrit)
      raw *= Math.max(0, 1 + (multiplier.factors[0].value - 1) * critRate);
    const hit =
      Math.max(0, raw) *
      (packet.category === "true" ? 1 : multiplier.chain) *
      packet.multiplier *
      flash.multiplier;
    const rate = packet.eventsPerSecond * packet.hitsPerActivation;
    components.push({
      id: `skill:${packet.skillId}`,
      category:
        packet.category === "bird" || packet.category === "wolf"
          ? packet.category
          : "skill",
      element: packet.element,
      modeled: true,
      name: packet.name,
      hit,
      eventsPerSecond: rate,
      dps: hit * rate,
      source: packet.validation,
    });
    if (!packet.ignoreDefense && !packet.canCrit)
      warnings.push(
        `${packet.name}: สูตรสกิลจาก tooltip ยังไม่จำลอง DEF/P.PEN ของฮิตไม่คริ ต้องสอบเทียบก่อนใช้ผล`,
      );
  }
  for (const [id, lv] of Object.entries(b.skillLevels)) {
    if (
      lv > 0 &&
      !mechanics &&
      ![1510122, 1510124, 1513002, 1512004, 1512009].includes(Number(id))
    )
      warnings.push(
        `${c.skills.find((s) => s.id === Number(id))?.name.en ?? id}: เก็บระดับแล้ว; ใส่ผลเพิ่มใน Δ หรือดาเมจ proc ที่วัดเอง`,
      );
  }
  if (b.stats.atkMultiplier <= 0) warnings.push("ATK multiplier ต้องมากกว่า 0");
  if (main.factors.some((f) => f.value === 0))
    warnings.push("ตัวคูณบางก้อนเป็นศูนย์ ตรวจ Target RED และสเตตัส");
  const dps = components.reduce((sum, r) => sum + r.dps, 0);
  const baselineDps =
    (base.hit * critRate + b.stats.nonCritHit * (1 - critRate)) * aps;
  return {
    criticalHit: main.hit * flash.multiplier,
    expectedHit: expected,
    damagePerAttack: events > 0 ? mainDps / events : 0,
    dps,
    baselineDps,
    gain: baselineDps > 0 ? (dps / baselineDps - 1) * 100 : 0,
    factors: [
      ...main.factors,
      ...(flash.enabled
        ? [
            {
              name:
                b.flash.mode === "active"
                  ? "Divinity Flash · active"
                  : "Divinity Flash · average",
              value: flash.multiplier,
              detail: `ตัวคูณ PvE ทดลอง: 1 + 84% × uptime ${Math.round(flash.uptime * 10000) / 100}%; ยังต้องเทียบกับเกม`,
            },
          ]
        : []),
    ],
    components,
    warnings: [...new Set(warnings)],
    delta: d,
    pendingCards,
    applied,
    flash,
    mechanics,
  };
}
