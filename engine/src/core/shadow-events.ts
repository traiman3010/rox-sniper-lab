import type { Build, Catalog, Target } from "./types";
import type {
  CombatEvent,
  CombatModifiers,
  CombatSimulationInput,
  ScheduledComponent,
} from "./combat-simulation";
import { critDamage } from "./damage";
import { emptyDelta } from "./model";

/** Explicit experiment choices; ordinary arrows do not establish skill crit rules. */
export interface ShadowEventScenario {
  doubleStrafe: boolean;
  focusedShot: boolean;
  criticalPolicy: "all-critical";
  procOverlap: "independent";
  doubleStrafePackets: "combined-total";
  skillFlatCriticalPolicy: "included" | "excluded";
  cooldownSeconds: [number, number];
  delaySeconds: [number, number];
  debuffs: "excluded" | "source-scenario";
  focusedMarksFromShadow: boolean;
  markExpiry: "refresh-all" | "individual";
  debuffScope: "arrows-only" | "all-physical";
}

/** Opt-in only. Zero ICD and independent proc overlap are unverified choices. */
export const defaultShadowEventScenario = (): ShadowEventScenario => ({
  doubleStrafe: true,
  focusedShot: true,
  criticalPolicy: "all-critical",
  procOverlap: "independent",
  doubleStrafePackets: "combined-total",
  skillFlatCriticalPolicy: "included",
  cooldownSeconds: [0, 0],
  delaySeconds: [0, 0],
  debuffs: "excluded",
  focusedMarksFromShadow: false,
  markExpiry: "refresh-all",
  debuffScope: "arrows-only",
});

const SHADOW_ATTACKS = [
  {
    id: "shadow:double-strafe",
    label: "Shadow · Double Strafe",
    nodeIds: [15000217, 15000219],
    upgraded: 15000219,
    skillId: 1500121,
  },
  {
    id: "shadow:focused-shot",
    label: "Shadow · Focused Shot",
    nodeIds: [15000221, 15000223],
    upgraded: 15000223,
    skillId: 1510133,
  },
] as const;

function sourceFactor(
  catalog: Catalog,
  id: number,
  level: number,
  order: number,
) {
  const skill = catalog.skills.find((s) => s.id === id);
  const value = skill?.factorsByLevel[String(level)]?.find(
    (f) => f.FactorOrder === order,
  )?.FinalFactor;
  if (
    !skill ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > skill.maxLevel ||
    value === undefined ||
    !Number.isFinite(value)
  )
    throw Error(`ไม่มี factor สกิล ${id} Lv.${level} order${order}`);
  return value;
}

interface ShadowPacketFormula {
  coefficient: number;
  flat: number;
}

/** Uses the same outgoing critical chain as the source panel; no permanent re-add. */
export function shadowSkillHit(
  build: Build,
  catalog: Catalog,
  target: Target,
  formula: ShadowPacketFormula,
  skillFlatCriticalPolicy: ShadowEventScenario["skillFlatCriticalPolicy"],
  modifiers: CombatModifiers,
  reductionPoints = 0,
) {
  const element = build.attackElement;
  const dynamic = {
    ...build,
    targetReductionOverride:
      (build.targetReductionOverride ?? target.finalPdmgRed) -
      reductionPoints / 100,
  };
  const delta = {
    ...emptyDelta(),
    critDamage: modifiers.critDamageBonus,
    atkPercent: modifiers.atkPercent,
    elementEnhance:
      element === "Neutral"
        ? modifiers.neutralEnhance
        : element === "Shadow"
          ? modifiers.shadowEnhance
          : 0,
    finalDamageBonus: modifiers.finalDamageBonus,
    bonusRace: modifiers.raceDamagePercent,
    bonusElement: modifiers.targetElementBonusPercent,
  };
  const main = critDamage(dynamic, catalog, target, delta, element);
  const criticalMultiplier = Math.max(0, main.factors[0].value);
  const flatPhysical =
    build.stats.physicalBonus * (1 + build.stats.physicalBonusPercent / 100) -
    build.stats.physicalReduction;
  // The tooltip gives a combined total for Double Strafe, never twice this term.
  // Skill flat's crit bucket is explicit because its executable order is unknown.
  const raw =
    main.patk * formula.coefficient * criticalMultiplier +
    formula.flat *
      (skillFlatCriticalPolicy === "included" ? criticalMultiplier : 1) +
    flatPhysical;
  return (
    Math.max(0, raw) *
    main.chain *
    (1 + modifiers.bossDamagePercent / 100) *
    modifiers.independentMultiplier
  );
}

/** Fresh source-panel input only. Adds packets/debuff declarations, never panel stats. */
export function attachShadowEvents(
  base: {
    input: CombatSimulationInput;
    warnings: string[];
    addedChannels: { id: string; label: string }[];
    scenarioNotes: string[];
  },
  build: Build,
  catalog: Catalog,
  scenario: ShadowEventScenario | undefined,
) {
  if (!scenario) return base;
  if (
    typeof scenario.doubleStrafe !== "boolean" ||
    typeof scenario.focusedShot !== "boolean" ||
    typeof scenario.focusedMarksFromShadow !== "boolean" ||
    scenario.criticalPolicy !== "all-critical" ||
    scenario.procOverlap !== "independent" ||
    scenario.doubleStrafePackets !== "combined-total" ||
    !["included", "excluded"].includes(scenario.skillFlatCriticalPolicy) ||
    !["excluded", "source-scenario"].includes(scenario.debuffs) ||
    !["refresh-all", "individual"].includes(scenario.markExpiry) ||
    !["arrows-only", "all-physical"].includes(scenario.debuffScope) ||
    ![scenario.cooldownSeconds, scenario.delaySeconds].every(
      (a) =>
        Array.isArray(a) &&
        a.length === 2 &&
        a.every((n) => Number.isFinite(n) && n >= 0 && n <= 60),
    )
  )
    throw Error("ต้องระบุสมมติฐาน Shadow, คูลดาวน์ และลำดับดาเมจอย่างชัดเจน");
  if (
    build.mechanics.enabled ||
    Object.values(build.delta).some((n) => n !== 0) ||
    catalog.mechanics?.baseline !== catalog.meta.version
  )
    throw Error(
      "Shadow ต้องใช้ final panel และตาราง mechanics ที่ตรง baseline",
    );
  const catalogTarget = catalog.targets.find((t) => t.id === build.targetId);
  if (!catalogTarget) throw Error("ไม่มีเป้าหมายสำหรับสกิล Shadow");
  const target: Target = {
    ...catalogTarget,
    size: build.targetSizeOverride ?? catalogTarget.size,
  };
  const input: CombatSimulationInput = {
    ...base.input,
    components: (base.input.components ?? []).map((c) => structuredClone(c)),
    targetDebuffs: structuredClone(base.input.targetDebuffs ?? []),
  };
  const formulas = new Map<string, ShadowPacketFormula>();
  const addedChannels = [...base.addedChannels];
  const notes = [
    ...base.scenarioNotes,
    "Shadow แบบทดลอง: proc แยกอิสระต่อ normal หนึ่งแพ็กเก็ต; DS/Focus เกิดพร้อมกันได้ ไม่มี cast lockout หรือ recursive proc",
    "Shadow DS/Focus มีสิทธิ์คริตามข้อความ client; ฉากนี้กำหนดคริ100%แยกจากสิทธิ์คริของนก/Warg",
    `Double Strafe ใช้หนึ่งแพ็กเก็ตเป็นดาเมจรวมสองลูก ไม่คูณ2; flat สกิล${scenario.skillFlatCriticalPolicy === "included" ? "รับ" : "ไม่รับ"}ตัวคูณคริตามสมมติฐาน`,
    "Flat P.DMG ของตัวละครบวกครั้งเดียวต่อแพ็กเก็ตดาเมจรวมหลังคริ; การแยก flat/คริรายลูกจริงยังไม่ยืนยัน",
    `คูลดาวน์/ดีเลย์ Shadow ที่ตั้ง ${scenario.cooldownSeconds.join("/")}s / ${scenario.delaySeconds.join("/")}s ไม่ใช่เวลาที่วัดจากเกม`,
  ];
  const affectedCategories =
    scenario.debuffScope === "all-physical"
      ? (["normal", "skill", "bird", "wolf"] as const)
      : (["normal", "skill"] as const);
  for (const [index, attack] of SHADOW_ATTACKS.entries()) {
    if (!(index === 0 ? scenario.doubleStrafe : scenario.focusedShot)) continue;
    const selected = attack.nodeIds.filter(
      (id) => (build.mechanics.shadowNodeLevels[String(id)] ?? 0) > 0,
    );
    if (selected.length !== 1)
      throw Error(`${attack.label}: ต้องมี Shadow ที่เลือกเพียงทางเดียว`);
    const node = catalog.mechanics!.shadowNodes.find(
      (n) => n.id === selected[0],
    );
    const nodeLevel = build.mechanics.shadowNodeLevels[String(selected[0])];
    if (
      !node ||
      node.weaponId !== build.mechanics.shadowWeaponId ||
      !Number.isInteger(nodeLevel) ||
      nodeLevel < 1 ||
      nodeLevel > node.maxLevel
    )
      throw Error(`ระดับ Shadow ${selected[0]} ไม่ตรงแหล่งข้อมูล`);
    const nodeFactor = (order: number) => {
      const value = node.factorsByLevel[String(nodeLevel)]?.find(
        (f) => f.order === order,
      )?.value;
      if (value === undefined || value === null || !Number.isFinite(value))
        throw Error(
          `ไม่มี factor Shadow ${node.id} Lv.${nodeLevel} order${order}`,
        );
      return value;
    };
    const level = nodeFactor(2);
    const chance = nodeFactor(1);
    if (chance < 0 || chance > 100) throw Error("โอกาส Shadow อยู่นอกขอบเขต");
    const formula = {
      coefficient: sourceFactor(catalog, attack.skillId, level, 1) / 100,
      flat: sourceFactor(catalog, attack.skillId, level, 2),
    };
    formulas.set(attack.id, formula);
    const hit = shadowSkillHit(
      build,
      catalog,
      target,
      formula,
      scenario.skillFlatCriticalPolicy,
      {
        critDamageBonus: 0,
        neutralEnhance: 0,
        shadowEnhance: 0,
        atkPercent: 0,
        finalDamageBonus: 0,
        bossDamagePercent: 0,
        raceDamagePercent: 0,
        targetElementBonusPercent: 0,
        independentMultiplier: 1,
      },
    );
    const component: ScheduledComponent = {
      id: attack.id,
      label: `${attack.label} Lv.${level}`,
      category: "skill",
      hit,
      criticalHit: hit,
      critChance: 100,
      rate: 0,
      element: build.attackElement,
      triggeredBy: {
        categories: ["normal"],
        sourceIds: ["normal"],
        chancePercent: chance,
        cooldownSeconds: scenario.cooldownSeconds[index],
        delaySeconds: scenario.delaySeconds[index],
      },
      canTriggerEffects: false,
      applyDynamicEffects: true,
    };
    if (input.components!.some((c) => c.id === component.id))
      throw Error(`สกิล Shadow ซ้ำ ${component.id}`);
    input.components!.push(component);
    addedChannels.push({ id: attack.id, label: component.label });
    notes.push(
      `${attack.label}: ใช้ระดับที่ Shadow ระบุ Lv.${level}, chance${chance}%; ไม่ใช้ระดับสกิลธรรมดาแทน`,
    );
    if (scenario.debuffs !== "source-scenario") continue;
    if (index === 0 && node.id === attack.upgraded)
      input.targetDebuffs!.push({
        id: "shadow:double-strafe-reduction",
        triggerSourceIds: [component.id],
        affectedCategories: [...affectedCategories],
        durationSeconds: 6,
        maxStacks: 1,
        expiry: "refresh-all",
        finalPhysicalReductionPointsPerStack: nodeFactor(3),
      });
    if (index === 1 && scenario.focusedMarksFromShadow) {
      const model = catalog.mechanics!.skills.find(
        (s) => s.id === attack.skillId,
      )?.model;
      if (
        !model ||
        typeof model.markPercent !== "number" ||
        typeof model.maxMarks !== "number" ||
        typeof model.durationSeconds !== "number"
      )
        throw Error("ไม่มีข้อมูล Focused Shot marks ที่ตรวจแหล่งได้");
      input.targetDebuffs!.push({
        id: "shadow:focused-marks",
        triggerSourceIds: [component.id],
        affectedCategories: [...affectedCategories],
        durationSeconds: model.durationSeconds,
        maxStacks: model.maxMarks,
        expiry: scenario.markExpiry,
        physicalTakenPercentPerStack: model.markPercent,
      });
    }
  }
  if (scenario.debuffs === "excluded")
    notes.push(
      "ฉากนี้ไม่รวม DS ลด Final P.DMG RED และ Focus marks; เป็นผลรวมบางส่วนเท่านั้น",
    );
  else
    notes.push(
      "Debuff เริ่ม0และเพิ่มหลังฮิต; DS ก่อน Focus เมื่อเวลาเดียวกันเป็นลำดับโมเดล ไม่ใช่ queue ที่ยืนยันจากเกม",
      `ขอบเขต debuff ${scenario.debuffScope} เป็นสมมติฐาน; DS ลด RED เป็น percentage points, Focus เป็นก้อนรับดาเมจแยก ยังไม่ยืนยัน server bucket`,
      scenario.focusedMarksFromShadow
        ? "เปิดสมมติฐานว่า Focus ที่ Shadow เรียกสร้าง marks ธรรมดาได้; ทุกฮิตเพิ่มหนึ่งชั้นตาม expiry ที่เลือก"
        : "ไม่สมมติว่า Focus จาก Shadow สร้าง marks; ส่วนนี้ยังไม่รวม",
    );
  notes.push(
    "ไม่รวมผลลดฮีลของ Focus ต่อดาเมจออก; Wolf Fang/สิทธิ์คริ Warg/DEF-P.PEN ของฮิตไม่คริยังไม่ครบ",
  );
  const resolver = base.input.resolveHit;
  if (!resolver) throw Error("Shadow ต้องใช้สูตร resolver จาก source panel");
  input.resolveHit = (event: CombatEvent, modifiers: CombatModifiers) => {
    const formula = formulas.get(event.sourceId);
    if (!formula) return resolver(event, modifiers);
    return shadowSkillHit(
      build,
      catalog,
      target,
      formula,
      scenario.skillFlatCriticalPolicy,
      modifiers,
      event.targetDebuffs?.finalPhysicalReductionPoints ?? 0,
    );
  };
  return {
    input,
    addedChannels,
    scenarioNotes: notes,
    warnings: [...new Set([...base.warnings, ...notes])],
  };
}
