import type { CharacterReview, CharacterPreset } from "./character-profile";
import type { Build, Catalog } from "./types";
import {
  characterCombatBuild,
  type CharacterCombatScenario,
} from "./character-combat";
import {
  projectCharacterStatChanges,
  type CharacterStatChanges,
} from "./character-stat-delta";
import { combatLabInput } from "./combat-lab";
import { attachWindhawkEvents } from "./windhawk-events";
import { attachShadowEvents } from "./shadow-events";
import {
  compareCombatBuilds,
  type CombatComparisonRequest,
  type CombatComparisonControl,
} from "./combat-comparison";

/** Shared pure preparation for source-panel diffs and constrained owned search. */
export function prepareCharacterCombatInput(
  build: Build,
  catalog: Catalog,
  scenario: CharacterCombatScenario,
  procCandidates: { natureFriendlyChancePercent: number | null },
) {
  const prepared = attachShadowEvents(
    attachWindhawkEvents(
      combatLabInput(build, catalog),
      build,
      catalog,
      scenario.windhawk,
      procCandidates.natureFriendlyChancePercent,
    ),
    build,
    catalog,
    scenario.shadow,
  );
  // Generic calculator guidance must not invite adding permanent skill stats
  // again when this adapter starts from the actual final panel.
  const genericSkillNote =
    ": เก็บระดับแล้ว; ใส่ผลเพิ่มใน Δ หรือดาเมจ proc ที่วัดเอง";
  return {
    ...prepared,
    warnings: prepared.warnings.map((note) =>
      note.endsWith(genericSkillNote)
        ? `${note.slice(0, -genericSkillNote.length) || "สกิลไม่ระบุชื่อ"}: สแตทถาวรใช้จากฐานแล้ว; ดาเมจและบัฟตามเวลาใช้เฉพาะโมเดลที่เปิด ยังต้องยืนยันส่วนที่เหลือ`
        : note,
    ),
  };
}

export function characterComparisonRequest(
  profile: CharacterReview,
  preset: CharacterPreset,
  catalog: Catalog,
  scenario: CharacterCombatScenario,
  changes: CharacterStatChanges,
  pairs = 20,
) {
  const anchor = characterCombatBuild(profile, preset, catalog, scenario);
  if (!anchor.supported) throw Error(anchor.reasons.join("; "));
  if (
    scenario.effectiveCritChance < 100 &&
    scenario.nonCriticalHit !== undefined &&
    Object.values(changes).some((n) => n !== 0)
  )
    throw Error(
      "ค่าฮิตไม่คริที่วัดไว้เป็นของฐานเดิม ยังไม่มีสูตรปรับไปชุดสแตทใหม่",
    );
  const projection = projectCharacterStatChanges(preset, anchor.build, changes);
  const baseline = structuredClone(anchor.build),
    candidate = projection.build;
  baseline.lab.runs = pairs;
  candidate.lab.runs = pairs;
  const prepared = [baseline, candidate].map((build) =>
    prepareCharacterCombatInput(
      build,
      catalog,
      scenario,
      anchor.procCandidates,
    ),
  );
  const coverage = structuredClone(anchor.coverage.channels);
  coverage.push(
    ...prepared[0].addedChannels.map((c) => ({
      kind: "component" as const,
      ...c,
      status: "modeled" as const,
      notes: ["สูตรสกิลและสถานะตามสถานการณ์ที่เลือก ยังไม่ยืนยันกับเกม"],
    })),
  );
  for (const c of coverage) {
    if (c.id === "nature-friendly" && scenario.windhawk?.nature)
      c.notes = [
        "รวม Nature ตามน้ำหนัก/คูลดาวน์และสมมติฐานที่เลือก; ระดับสกิล Ace และโบนัสยังไม่ยืนยันกับเกม",
      ];
    if (c.id === "ace-tamer" && scenario.windhawk?.ace)
      c.notes = [
        "รวม Ace แบบทดลองตามลำดับสะสม/หมดอายุ/ใช้ชั้นที่เลือก; ก้อนโบนัสสัตว์ยังต้องยืนยัน",
      ];
    if (
      c.id === "shadow-procs" &&
      (scenario.windhawk?.shadowFalcon || scenario.shadow)
    )
      c.notes = [
        "รวมเฉพาะโบนัส/แพ็กเก็ต Shadow ที่เปิด; proc overlap, cast lockout, crit, debuff และ server bucket ยังเป็นสถานการณ์ทดลอง",
        ...(scenario.shadow ? prepared[0].scenarioNotes : []),
      ];
  }
  const channelNames: Record<string, string> = {
    normal: "โจมตีธรรมดา",
    bird: "Falcon / Hawk",
    wolf: "Prowling Wolf",
    "nature-friendly": "Nature Friendly",
    "wolf-fang": "Wolf Fang",
    "ace-tamer": "Ace Tamer",
    "shadow-procs": "สกิลและโบนัสเสริมจาก Shadow",
    "timed-item-effects": "เอฟเฟคอุปกรณ์ / การ์ด / แสงรัศมี",
    "noncritical-unresolved": "ฮิตไม่คริที่ยังไม่ทราบ",
  };
  const channels = coverage.map((entry) => ({
    kind: entry.kind,
    id: entry.id,
    label: channelNames[entry.id] ?? entry.id,
  }));
  const context = {
    characterUid: anchor.provenance.characterUid,
    sourceSnapshotKey: anchor.provenance.sourceSnapshotKey,
    modelRevision: `source-panel-60s:${profile.catalogBaseline}:shadow-events-v1`,
    scenarioKey: JSON.stringify({
      target: scenario.target,
      attackElement: scenario.attackElement,
      bossRule: scenario.bossRule,
      attackRate: scenario.attackRate,
      effectiveCritChance: scenario.effectiveCritChance,
      critReduction: scenario.targetCritReduction,
      finalDamageReduction: scenario.targetFinalDamageReduction,
      targetKind: scenario.targetKind,
      animals: scenario.animals,
      windhawk: scenario.windhawk
        ? [
            scenario.windhawk.nature,
            scenario.windhawk.ace,
            scenario.windhawk.shadowFalcon,
            scenario.windhawk.natureWeights,
            scenario.windhawk.natureCooldowns,
            scenario.windhawk.natureActiveBonus,
            scenario.windhawk.aceExpiry,
            scenario.windhawk.aceGainTiming,
            scenario.windhawk.consumedHitBonus,
            scenario.windhawk.consumedHitGain,
            scenario.windhawk.boomerangSpacingSeconds,
          ]
        : null,
      shadow: scenario.shadow
        ? [
            scenario.shadow.doubleStrafe,
            scenario.shadow.focusedShot,
            scenario.shadow.criticalPolicy,
            scenario.shadow.procOverlap,
            scenario.shadow.doubleStrafePackets,
            scenario.shadow.skillFlatCriticalPolicy,
            scenario.shadow.cooldownSeconds,
            scenario.shadow.delaySeconds,
            scenario.shadow.debuffs,
            scenario.shadow.focusedMarksFromShadow,
            scenario.shadow.markExpiry,
            scenario.shadow.debuffScope,
          ]
        : null,
      rotation: "normal-passives-single-target-zero-initial-stacks",
    }),
    channels,
  };
  const request: CombatComparisonRequest = {
    context,
    duration: 60,
    pairs,
    seed: scenario.seed ?? 20261015,
    baseline: {
      label: `${preset.name} · ฐานที่อ่านจริง`,
      input: prepared[0].input,
      evidence: {
        ...context,
        channels: structuredClone(coverage),
        hitSemantics: "unbuffed-hit-inputs",
        modelUncertainties: [...anchor.warnings, ...prepared[0].warnings],
      },
    },
    candidate: {
      label: `${preset.name} · สมมติผลต่างสแตท`,
      input: prepared[1].input,
      evidence: {
        ...context,
        channels: structuredClone(coverage),
        hitSemantics: "unbuffed-hit-inputs",
        modelUncertainties: [
          ...anchor.warnings,
          ...projection.notes,
          ...prepared[1].warnings,
          "ผลต่างสแตทเป็นสมมติฐาน ยังไม่ได้ผูกเป็นชุดไอเท็มที่มีจริงทั้งชุด",
        ],
      },
    },
  };
  return {
    request,
    baseline,
    candidate,
    provenance: anchor.provenance,
    procCandidates: anchor.procCandidates,
    learnedSkills: anchor.learnedSkills,
    shadowCandidates: anchor.shadowCandidates,
    unresolved: coverage
      .filter((c) => c.status === "unresolved")
      .flatMap((c) => c.notes),
    projectionNotes: projection.notes,
  };
}

export async function compareCharacterStatChanges(
  profile: CharacterReview,
  preset: CharacterPreset,
  catalog: Catalog,
  scenario: CharacterCombatScenario,
  changes: CharacterStatChanges,
  pairs = 20,
  control?: CombatComparisonControl,
) {
  const prepared = characterComparisonRequest(
    profile,
    preset,
    catalog,
    scenario,
    changes,
    pairs,
  );
  const result = await compareCombatBuilds(prepared.request, control);
  return {
    result,
    baseline: prepared.baseline,
    candidate: prepared.candidate,
    provenance: prepared.provenance,
    procCandidates: prepared.procCandidates,
    unresolved: prepared.unresolved,
    projectionNotes: prepared.projectionNotes,
  };
}
export type CharacterCombatComparisonOutput = Awaited<
  ReturnType<typeof compareCharacterStatChanges>
>;
