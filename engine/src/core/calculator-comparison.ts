import type { Build, Catalog } from "./types";
import { combatLabInput } from "./combat-lab";
import {
  compareCombatBuilds,
  type CombatComparisonRequest,
  type CombatChannelEvidence,
  type CombatComparisonControl,
} from "./combat-comparison";
import { effectRule } from "./effect-rules";

function scenario(build: Build) {
  return JSON.stringify({
    target: build.targetId,
    size: build.targetSizeOverride ?? null,
    reductionOverride: build.targetReductionOverride,
    boss: build.bossRule,
    critReduction: build.stats.critReduction,
    damageReduction: build.stats.finalDamageReduction,
    physicalReduction: build.stats.physicalReduction,
    kind: build.lab.targetKind,
    poisoned: build.lab.poisoned,
    statuses: [...build.lab.statuses].sort(),
    bossStacking: build.lab.bossStacking,
    targetHp: build.mechanics.targetHpPercent,
    targetMaxHp: build.mechanics.targetMaxHp,
    enemies: build.mechanics.targetCount,
  });
}

/** Measured hits cannot be reused unchanged after altering their unknown scaling. */
function checkMeasuredSwap(before: Build, after: Build) {
  const keys = [
    "patk",
    "dex",
    "int",
    "critDamage",
    "finalPhysicalBonus",
    "physicalBonus",
    "physicalBonusPercent",
    "elementEnhance",
    "neutralEnhance",
    "sizeEnhance",
    "bonusElement",
    "bonusRace",
    "finalDamageBonus",
    "atkMultiplier",
    "increaseDex",
  ] as const;
  const changed =
    keys.some((key) => before.stats[key] !== after.stats[key]) ||
    before.attackElement !== after.attackElement ||
    JSON.stringify(before.cards) !== JSON.stringify(after.cards) ||
    JSON.stringify(before.gear) !== JSON.stringify(after.gear) ||
    JSON.stringify(before.mechanics) !== JSON.stringify(after.mechanics) ||
    JSON.stringify(before.skillLevels) !== JSON.stringify(after.skillLevels) ||
    JSON.stringify(before.delta) !== JSON.stringify(after.delta) ||
    JSON.stringify(before.enchants) !== JSON.stringify(after.enchants) ||
    JSON.stringify(before.slotConfiguration) !==
      JSON.stringify(after.slotConfiguration);
  if (!changed) return;
  if (
    (before.stats.nonCritHit > 0 || after.stats.nonCritHit > 0) &&
    (before.stats.critRate < 100 || after.stats.critRate < 100)
  )
    throw Error(
      "ฮิตไม่คริที่วัดไว้ยังไม่มีสูตรปรับตามสแตท กรุณายืนยันค่าของชุดใหม่ก่อนเปรียบเทียบ",
    );
  for (const id of ["falcon", "wolf"] as const) {
    if (
      [before, after].some(
        (b) => b.combat[id] && b.combat[`${id}Model`] === "measured",
      )
    )
      throw Error(
        `${id === "falcon" ? "Falcon" : "Warg"}: ดาเมจที่วัดไว้ปรับตามสแตทใหม่ไม่ได้ เลือกสูตร client ทดลอง หรือรอสอบเทียบค่าของชุดใหม่`,
      );
  }
  if ([before, after].some((b) => b.extraProcs.some((p) => p.enabled)))
    throw Error(
      "มีแถวดาเมจเสริมที่วัดเอง ต้องกำหนดผลของสแตทชุดใหม่ก่อนเปรียบเทียบ",
    );
}

export function calculatorComparisonRequest(
  baseline: Build,
  candidate: Build,
  catalog: Catalog,
  sourceSnapshotKey: string,
): CombatComparisonRequest {
  for (const build of [baseline, candidate]) {
    if (
      !Object.values(build.stats).every(Number.isFinite) ||
      build.stats.patk < 0 ||
      build.stats.dex < 0 ||
      build.stats.int < 0 ||
      build.stats.atkMultiplier <= 0 ||
      build.stats.critRate < 0 ||
      build.stats.attackRate < 0 ||
      build.stats.attackRate > 100
    )
      throw Error("สแตทชุดทดลองอยู่นอกขอบเขตที่คำนวณได้");
  }
  if (scenario(baseline) !== scenario(candidate))
    throw Error("เปรียบเทียบต้องใช้เป้าหมายและสถานะเป้าหมายเดียวกัน");
  checkMeasuredSwap(baseline, candidate);
  const prepared = [baseline, candidate].map((b) => {
    const prepared = combatLabInput(b, catalog);
    // Preserve recorded stats; only probability inputs are bounded for the timeline.
    prepared.input.criticalChance = Math.min(100, b.stats.critRate);
    for (const component of prepared.input.components ?? []) {
      if (component.critChance !== undefined)
        component.critChance = Math.min(100, component.critChance);
    }
    if (b.stats.critRate > 100)
      prepared.warnings.push(
        "Final Crit ที่เกิน 100% เก็บไว้ในบิลด์ แต่โอกาสสุ่มจำกัด 100%; ยังไม่จำลอง Anti-Crit ของเป้าหมาย",
      );
    return prepared;
  });
  const channelMap = new Map<
    string,
    { kind: "component" | "effect"; id: string; label: string }
  >();
  const add = (kind: "component" | "effect", id: string, label: string) =>
    channelMap.set(`${kind}:${id}`, { kind, id, label });
  add("component", "normal", "โจมตีธรรมดา");
  for (const { input } of prepared) {
    for (const component of input.components ?? [])
      add("component", component.id, component.label);
    for (const effect of input.effects.filter((e) => e.enabled))
      add("effect", effect.id, effectRule(effect.id).label);
  }
  add("component", "windhawk-unreconciled", "กลไก Wind Hawk ที่ยังไม่รวมครบ");
  const channels = [...channelMap.values()];
  const context = {
    characterUid: "hypothetical:calculator-baseline",
    sourceSnapshotKey,
    modelRevision: `calculator-timeline:${catalog.meta.version}:${catalog.mechanics?.baseline ?? "none"}`,
    scenarioKey: scenario(baseline),
    channels,
  };
  const rows = prepared.map(({ input, warnings }, index) => {
    const evidence: CombatChannelEvidence[] = channels.map((channel) => {
      if (channel.id === "windhawk-unreconciled")
        return {
          ...channel,
          status: "unresolved",
          notes: [
            "ยังไม่ยืนยัน Nature Friendly, โบนัสเฉพาะนก และลำดับการเกิด/ใช้ชั้น Ace Tamer",
          ],
        };
      const present =
        channel.kind === "component"
          ? channel.id === "normal" ||
            input.components?.some((p) => p.id === channel.id)
          : input.effects.some((p) => p.id === channel.id && p.enabled);
      return {
        ...channel,
        status: present ? "modeled" : "not-applicable",
        notes: [
          present
            ? "ใช้สูตรและจังหวะของตัวจำลองปัจจุบัน ยังไม่สอบเทียบกับเกมครบ"
            : "ชุดนี้ไม่ได้เปิดแหล่งดาเมจหรือเอฟเฟคนี้",
        ],
      };
    });
    return {
      label: index === 0 ? "ชุดฐาน" : "ชุดทดลอง",
      input: { ...input, duration: 60 },
      evidence: {
        ...context,
        hitSemantics: "unbuffed-hit-inputs" as const,
        channels: evidence,
        modelUncertainties: [
          "บิลด์จากหน้าคำนวณ เก็บแยกจากตัวละครจริง ยังไม่ใช่ optimizer ของทั้งคลัง",
          ...warnings,
        ],
      },
    };
  });
  return {
    context,
    baseline: rows[0],
    candidate: rows[1],
    duration: 60,
    pairs: baseline.lab.runs,
    seed: baseline.lab.seed,
  };
}

export function compareCalculatorBuilds(
  baseline: Build,
  candidate: Build,
  catalog: Catalog,
  sourceSnapshotKey: string,
  control?: CombatComparisonControl,
) {
  return compareCombatBuilds(
    calculatorComparisonRequest(
      baseline,
      candidate,
      catalog,
      sourceSnapshotKey,
    ),
    control,
  );
}
