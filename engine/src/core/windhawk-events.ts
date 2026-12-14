import type { Build, Catalog } from "./types";
import type {
  CombatSimulationInput,
  CombatModifiers,
  ScheduledComponent,
} from "./combat-simulation";
import type { AceTamerScenario } from "./ace-tamer";
import { emptyCombatModifiers } from "./combat-simulation";

export interface WindhawkEventScenario {
  nature: boolean;
  ace: boolean;
  shadowFalcon: boolean;
  natureWeights: [number, number, number];
  natureCooldowns: [number, number, number];
  natureActiveBonus: boolean;
  aceExpiry: AceTamerScenario["expiry"];
  aceGainTiming: AceTamerScenario["gainTiming"];
  consumedHitBonus: AceTamerScenario["consumedHitBonus"];
  consumedHitGain: AceTamerScenario["consumedHitGain"];
  boomerangSpacingSeconds: number;
}
/** Named experiment defaults, not measured probabilities/ordering. Opt-in only. */
export const defaultWindhawkEventScenario = (): WindhawkEventScenario => ({
  nature: true,
  ace: true,
  shadowFalcon: true,
  natureWeights: [1, 1, 1],
  natureCooldowns: [2.7, 2.7, 2.7],
  natureActiveBonus: false,
  aceExpiry: "refresh-all",
  aceGainTiming: "after-hit",
  consumedHitBonus: "snapshot",
  consumedHitGain: "once",
  boomerangSpacingSeconds: 0,
});
export const NATURE_CHILDREN = [
  {
    skillId: 1510123,
    id: "nature:blitz",
    label: "Nature · Blitz Beat",
    hawkOrder: 4,
  },
  {
    skillId: 1511121,
    id: "nature:assault",
    label: "Nature · Falcon Assault",
    hawkOrder: 5,
  },
  {
    skillId: 1513001,
    id: "nature:boomerang",
    label: "Nature · Hawk Boomerang",
    hawkOrder: 6,
  },
] as const;

function factor(build: Build, catalog: Catalog, id: number, order: number) {
  const level = build.skillLevels[String(id)];
  const value = catalog.skills
    .find((s) => s.id === id)
    ?.factorsByLevel[String(level)]?.find(
      (f) => f.FactorOrder === order,
    )?.FinalFactor;
  if (!level || value === undefined || !Number.isFinite(value))
    throw Error(
      `ไม่มี factor ที่ยืนยันแหล่งข้อมูลสำหรับสกิล ${id} Lv.${level} order${order}`,
    );
  return value;
}
function shadow(build: Build, catalog: Catalog, id: number, order: number) {
  const level = build.mechanics.shadowNodeLevels[String(id)] ?? 0;
  if (!level) return 0;
  if (!catalog.mechanics || catalog.mechanics.baseline !== catalog.meta.version)
    throw Error("ตาราง Shadow ไม่ตรง baseline");
  const node = catalog.mechanics.shadowNodes.find((n) => n.id === id);
  const value = node?.factorsByLevel[String(level)]?.find(
    (f) => f.order === order,
  )?.value;
  if (
    !node ||
    node.weaponId !== build.mechanics.shadowWeaponId ||
    value === null ||
    value === undefined ||
    !Number.isFinite(value)
  )
    throw Error(`ไม่มี factor Shadow ${id} Lv.${level}`);
  return value;
}
/** Same provisional bird basis as the existing lab; no P.ATK-percent sensitivity. */
export function rawWindhawkBirdHit(
  build: Build,
  catalog: Catalog,
  skillId: number,
) {
  const { dex, int } = build.stats;
  const hawk =
    build.job === 1513 && (build.skillLevels["1513002"] ?? 0) > 0 && dex > int;
  const crow =
    factor(build, catalog, 1510124, 1) +
    (Math.max(dex, int) * factor(build, catalog, 1510124, 2)) / 100;
  const basis = crow + ((hawk ? dex : int) / 8) ** 1.8 + (hawk ? int : dex) * 2;
  const order =
    skillId === 1510122
      ? 3
      : NATURE_CHILDREN.find((c) => c.skillId === skillId)?.hawkOrder;
  if (!order) throw Error("สกิลนี้ไม่ใช่สกิลนกที่รองรับ");
  // Confirm learned child level even when Hawk supplies its replacement factor.
  const ordinary = factor(build, catalog, skillId, 1);
  const hit =
    basis * (hawk ? factor(build, catalog, 1513002, order) : ordinary) +
    (hawk || skillId === 1513001 ? 0 : factor(build, catalog, skillId, 2));
  if (!Number.isFinite(hit) || hit <= 0) throw Error("สูตรนกอยู่นอกขอบเขต");
  return hit;
}

/** Extend a fresh source-panel input. Never modify the build, profile or card stats. */
export function attachWindhawkEvents(
  base: { input: CombatSimulationInput; warnings: string[] },
  build: Build,
  catalog: Catalog,
  scenario: WindhawkEventScenario | undefined,
  natureChance: number | null,
) {
  if (!scenario)
    return {
      ...base,
      addedChannels: [] as { id: string; label: string }[],
      scenarioNotes: [] as string[],
    };
  if (
    [
      scenario.nature,
      scenario.ace,
      scenario.shadowFalcon,
      scenario.natureActiveBonus,
    ].some((v) => typeof v !== "boolean")
  )
    throw Error("เงื่อนไข Wind Hawk ไม่ถูกต้อง");
  if (
    build.mechanics.enabled ||
    Object.values(build.delta).some((n) => n !== 0) ||
    build.combat.falconModel !== "client"
  )
    throw Error(
      "โมเดล Wind Hawk นี้ต้องใช้ฐาน final panel ที่ไม่มีส่วนเพิ่มซ้ำ",
    );
  if (scenario.nature && !scenario.ace)
    throw Error(
      "Nature/Hawk Boomerang ในฉากนี้ต้องใช้สถานะ Ace เพื่อกำหนดจำนวนฮิต",
    );
  const input: CombatSimulationInput = {
    ...base.input,
    components: (base.input.components ?? []).map((c) => structuredClone(c)),
  };
  const originalBird = base.input.components?.find((c) => c.id === "bird");
  if ((scenario.nature || scenario.shadowFalcon) && !originalBird)
    throw Error("ต้องเปิด Falconry ก่อนใช้ Nature/Shadow นก");
  const notes = [
    "เปิดโมเดล Nature/Ace/Shadow แบบทดลอง: ใช้กฎที่เลือกเหมือนกันทั้งสองชุด ยังไม่ใช่ผลยืนยันในเกม",
  ];
  const addedChannels: { id: string; label: string }[] = [];
  let falconMultiplier = 1;
  if (scenario.shadowFalcon) {
    if (
      build.mechanics.shadowNodeLevels["15000226"] &&
      build.mechanics.shadowNodeLevels["15000228"]
    )
      throw Error("เลือก Shadow เพิ่มดาเมจ Falcon ได้เพียงทางเดียว");
    falconMultiplier +=
      (shadow(build, catalog, 15000226, 1) +
        shadow(build, catalog, 15000228, 1)) /
      100;
    notes.push(
      "Shadow เพิ่มดาเมจ Falconry ใช้เป็นตัวคูณเฉพาะ Falconry; ไม่บวกเป็นสแตทธนูหรือเพิ่มให้ Nature ทุกสกิล",
    );
    const bird = input.components!.find((c) => c.id === "bird")!;
    bird.hit *= falconMultiplier;
    if (bird.criticalHit !== undefined) bird.criticalHit *= falconMultiplier;
    if (input.target.kind === "normal")
      notes.push("ยังไม่รวมดาเมจแท้จริงตาม MAX HP เป้าหมายจาก Shadow");
  }
  if (scenario.ace) {
    const model = catalog.mechanics?.skills.find(
      (s) => s.id === 1511133,
    )?.model;
    if (
      !model ||
      typeof model.durationSeconds !== "number" ||
      typeof model.maxStacks !== "number"
    )
      throw Error("ไม่มีแหล่งระยะเวลาและเพดาน Ace");
    input.aceTamer = {
      bonusPercentPerStack:
        factor(build, catalog, 1511133, 1) +
        shadow(build, catalog, 15000230, 1),
      maxStacks: model.maxStacks + shadow(build, catalog, 15000230, 2),
      durationSeconds: model.durationSeconds,
      expiry: scenario.aceExpiry,
      gainTiming: scenario.aceGainTiming,
      consumedHitBonus: scenario.consumedHitBonus,
      consumedHitGain: scenario.consumedHitGain,
    };
    for (const c of input.components!)
      if (["bird", "wolf"].includes(c.id)) c.ace = { gainStack: true };
    notes.push(
      "Ace เริ่ม0ชั้น ใช้โบนัสเฉพาะนก/Warg; ลำดับสะสม การรีเฟรช และโบนัสดาเมจ Boomerang เป็นเงื่อนไขทดลอง",
    );
  }
  const childRatios = new Map<string, number>();
  if (scenario.nature) {
    if (
      !(build.skillLevels["1513003"] > 0) ||
      natureChance === null ||
      !Number.isFinite(natureChance) ||
      natureChance < 0 ||
      natureChance > 100
    )
      throw Error("ไม่มีระดับหรือโอกาส Nature ที่ผูกกับแหล่งข้อมูล");
    if (
      scenario.natureWeights.length !== 3 ||
      scenario.natureCooldowns.length !== 3 ||
      scenario.natureWeights.some(
        (n) => !Number.isFinite(n) || n <= 0 || n > 1e6,
      ) ||
      scenario.natureCooldowns.some(
        (n) => !Number.isFinite(n) || n < 0 || n > 3600,
      ) ||
      !Number.isFinite(scenario.boomerangSpacingSeconds) ||
      scenario.boomerangSpacingSeconds < 0 ||
      scenario.boomerangSpacingSeconds > 60
    )
      throw Error("ต้องระบุน้ำหนัก คูลดาวน์รายสกิล และช่วงห่างฮิตอย่างชัดเจน");
    const falconRaw = rawWindhawkBirdHit(build, catalog, 1510122);
    for (const child of NATURE_CHILDREN) {
      const ratio =
        (rawWindhawkBirdHit(build, catalog, child.skillId) / falconRaw) *
        (scenario.natureActiveBonus
          ? 1 + factor(build, catalog, 1513002, 2) / 100
          : 1);
      childRatios.set(child.id, ratio);
      input.components!.push({
        id: child.id,
        label: child.label,
        category: "bird",
        hit: originalBird!.hit * ratio,
        ...(originalBird!.criticalHit !== undefined
          ? {
              criticalHit: originalBird!.criticalHit * ratio,
              critChance: originalBird!.critChance,
            }
          : {}),
        rate: 0,
        element: "Neutral",
        applyDynamicEffects: true,
        canTriggerEffects: false,
        ace: {
          gainStack: true,
          ...(child.skillId === 1513001
            ? {
                consumeAll: {
                  hitSpacingSeconds: scenario.boomerangSpacingSeconds,
                },
              }
            : {}),
        },
      });
      addedChannels.push({ id: child.id, label: child.label });
    }
    input.components!.push({
      id: "nature-friendly",
      label: "Nature Friendly · ตัวสุ่ม",
      category: "bird",
      hit: 0,
      rate: 0,
      element: "Neutral",
      triggeredBy: {
        categories: ["normal"],
        sourceIds: ["normal"],
        chancePercent: natureChance,
        afterFailureOf: "bird",
        failureMode: "failed-roll",
        chooseOneReady: {
          allUnavailable: "skip",
          candidates: NATURE_CHILDREN.map((c, index) => ({
            componentId: c.id,
            weight: scenario.natureWeights[index],
            cooldownSeconds: scenario.natureCooldowns[index],
          })),
        },
      },
    });
    notes.push(
      "Nature สุ่มหนึ่งสกิลพร้อมใช้ตามคำอธิบายผู้ใช้; น้ำหนัก/คูลดาวน์ที่ตั้งเป็นสมมติฐาน ไม่ถือว่า1/3หรือ2.7วินาทีได้รับการยืนยัน",
      "ฉากนี้ใช้ระดับสกิลที่เรียน, Boomerang ต้องมีAceและใช้ทั้งหมด, ข้ามเมื่อไม่มีสกิลพร้อม, ไม่เพิ่ม ASPD จาก Blitz และไม่จำลอง cast lockout",
    );
  }
  const resolver = base.input.resolveHit!;
  input.resolveHit = (event, modifiers: CombatModifiers) => {
    const ratio = childRatios.get(event.sourceId);
    if (ratio !== undefined)
      return (
        resolver(
          {
            ...event,
            sourceId: "bird",
            category: "bird",
            element: "Neutral",
            component: originalBird!,
            baseHit: event.critical
              ? originalBird!.criticalHit!
              : originalBird!.hit,
          },
          modifiers,
        ) * ratio
      );
    return (
      resolver(event, modifiers) *
      (event.sourceId === "bird" ? falconMultiplier : 1)
    );
  };
  // Record source-template hits independently of current Ace stacks (zero initially).
  for (const c of input.components!)
    if (childRatios.has(c.id)) {
      const baseEvent = {
        time: 0,
        sourceId: c.id,
        category: c.category,
        element: c.element,
        critical: false,
        baseHit: c.hit,
        component: c,
      };
      c.hit = input.resolveHit(baseEvent, emptyCombatModifiers());
      if (c.criticalHit !== undefined)
        c.criticalHit = input.resolveHit(
          { ...baseEvent, critical: true },
          emptyCombatModifiers(),
        );
    }
  return {
    input,
    warnings: [...base.warnings, ...notes],
    addedChannels,
    scenarioNotes: notes,
  };
}
