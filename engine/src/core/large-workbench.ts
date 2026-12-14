import type { Build, Catalog } from "./types";
import type {
  CapturedRune,
  CharacterPreset,
  CharacterReview,
} from "./character-profile";
import { profileName, profileStat } from "./character-profile";
import type { DivinityCatalog } from "./divinity-comparison";
import { characterCombatBuild } from "./character-combat";
import { predictAttackStatSwap } from "./owned-rune-stat-model";
import { defaultWindhawkEventScenario } from "./windhawk-events";
import { defaultShadowEventScenario } from "./shadow-events";
import {
  referenceBuffScale,
  referenceDamageIncrease,
} from "./workbench-reference";
import { referenceWorkbenchExpectation } from "./workbench-expectation";
import { projectReferenceInt } from "./workbench-stat-reference";

export const WB_ELEMENTS = [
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
const RACES = [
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
export interface TrialChanges {
  finalDex: number;
  finalInt: number;
  finalAtk: number;
  finalAtkPercent: number;
  increaseAtkPoints: number;
  crit: number;
  neutral: number;
  size: number;
  race: number;
  finalPhysical: number;
  finalDamage: number;
}
export const emptyTrialChanges = (): TrialChanges => ({
  finalDex: 0,
  finalInt: 0,
  finalAtk: 0,
  finalAtkPercent: 0,
  increaseAtkPoints: 0,
  crit: 0,
  neutral: 0,
  size: 0,
  race: 0,
  finalPhysical: 0,
  finalDamage: 0,
});
export interface WorkbenchSettings {
  intIncreasePercent?: number;
  buffMode?: "sheet-average" | "active";
  improve?: boolean;
  precision?: boolean;
  spooky?: boolean;
  spookyLevel?: number;
  precisionAttackRate?: number;
  precisionCooldown?: number;
  targetPhysicalReduction?: number;
  activeEffects?: string[];
  targetId: string;
  element: string;
  attackRate: number;
  falconChance: number;
  natureChance: number;
  wolfChance: number;
  natureEnabled: boolean;
  wolfEnabled: boolean;
  shadowEnabled: boolean;
  natureCooldown: number;
  natureWeights: [number, number, number];
  aceStacks: number;
  trueSight: boolean;
  array: boolean;
  buffsBoth: boolean;
}
export interface ExpectedRow {
  id: string;
  label: string;
  hit: number;
  count: number;
  damage: number;
  formula: string;
}
export interface ExpectedDamage {
  rows: ExpectedRow[];
  total: number;
  natureAttempts: number;
  natureCasts: number;
  precisionSeconds?: number;
  reference?: {
    meanAceStacks: number;
    aceCap: number;
    meanFocusedStacks: number;
    boomerangCasts: number;
    timing: string;
  };
}

/** Deterministic mean-field ready-pool approximation. No RNG; zero-CD limit is exact.
 * A ready probability is consumed only by its selected child and restored after
 * that child's CD. Independent ready probabilities are an explicit approximation. */
export function expectedNatureCounts(
  rate: number,
  falcon: number,
  nature: number,
  duration: number,
  cooldowns: readonly number[],
  weights: readonly number[],
) {
  if (
    ![rate, falcon, nature, duration, ...cooldowns, ...weights].every(
      Number.isFinite,
    ) ||
    rate < 0 ||
    rate > 20 ||
    falcon < 0 ||
    falcon > 100 ||
    nature < 0 ||
    nature > 100 ||
    duration <= 0 ||
    duration > 600 ||
    cooldowns.length !== 3 ||
    weights.length !== 3 ||
    cooldowns.some((c) => c < 0 || c > 120) ||
    weights.some((w) => w <= 0 || w > 100)
  )
    throw Error("เงื่อนไข proc อยู่นอกขอบเขต");
  const attempts = (rate * duration * (1 - falcon / 100) * nature) / 100;
  const counts = [0, 0, 0],
    ready = [1, 1, 1];
  const steps = Math.ceil(duration / 0.025),
    dt = duration / steps;
  const queues = cooldowns.map(() => new Float64Array(steps + 1));
  for (let step = 0; step < steps; step++) {
    for (let i = 0; i < 3; i++)
      ready[i] = Math.min(1, ready[i] + queues[i][step]);
    const sum = ready.reduce((a, r, i) => a + r * weights[i], 0);
    if (sum <= 0) continue;
    const usable = 1 - ready.reduce((a, r) => a * (1 - r), 1);
    const mass = (attempts / steps) * usable;
    const allocation = ready.map((r, i) =>
      Math.min(r, (mass * r * weights[i]) / sum),
    );
    for (let i = 0; i < 3; i++) {
      counts[i] += allocation[i];
      if (cooldowns[i] === 0) continue;
      ready[i] -= allocation[i];
      const release = step + Math.max(1, Math.ceil(cooldowns[i] / dt));
      if (release < steps) queues[i][release] += allocation[i];
    }
  }
  return { attempts, counts };
}

export function workbenchAnchor(
  profile: CharacterReview,
  preset: CharacterPreset,
  catalog: Catalog,
  settings: WorkbenchSettings,
) {
  const target = catalog.targets.find((t) => t.id === settings.targetId);
  if (!target) throw Error("ไม่พบเป้าหมาย");
  const scenario = {
    finalCritPanel: profileStat(preset, 20) ?? 0,
    target: {
      ...target,
      // Sniper Lab: the preset's own size (was fixed to Large).
      size: preset.size,
      ...(settings.targetPhysicalReduction !== undefined
        ? { finalPdmgRed: settings.targetPhysicalReduction / 100 }
        : {}),
    },
    attackElement: settings.element,
    bossRule: true,
    targetCritReduction: 0,
    targetFinalDamageReduction: 0,
    attackRate: settings.attackRate,
    effectiveCritChance: 100,
    targetKind: "MVP" as const,
    animals: {
      falcon: true,
      warg: settings.wolfEnabled,
      // User's fixed comparison scenario: eligible arrows/skills/birds crit
      // on every hit. This does not replace the captured Final Crit panel stat.
      birdCanCrit: true,
      wargFollowing: true,
    },
    windhawk: {
      ...defaultWindhawkEventScenario(),
      nature: settings.natureEnabled,
      natureWeights: settings.natureWeights,
      natureCooldowns: [
        settings.natureCooldown,
        settings.natureCooldown,
        settings.natureCooldown,
      ] as [number, number, number],
    },
    ...(settings.shadowEnabled ? { shadow: defaultShadowEventScenario() } : {}),
  };
  const anchor = characterCombatBuild(profile, preset, catalog, scenario);
  if (!anchor.supported) throw Error(anchor.reasons.join("; "));
  anchor.build.mechanics.finalPhysicalPenetration =
    profileStat(preset, 314) ?? null;
  return { ...anchor, scenario };
}

const rawTotals = (runes: readonly CapturedRune[]) => {
  const out: Record<number, number> = {};
  for (const r of runes) {
    if (!r.attributes?.length) throw Error(`ชิ้น ${r.uid} ไม่มีข้อมูลสแตท`);
    for (const a of r.attributes) {
      if (!Number.isFinite(a.rawValue))
        throw Error(`ชิ้น ${r.uid} มีค่าที่ไม่ทราบ`);
      out[a.attrId] = (out[a.attrId] ?? 0) + a.rawValue!;
    }
  }
  return out;
};
export function runeTraits(
  runes: readonly CapturedRune[],
  divinity: DivinityCatalog,
) {
  const labels: Record<number, number> = {},
    groups: Record<number, number> = {},
    lights: string[] = [];
  const effectLevels: Record<string, number> = {};
  for (const r of runes) {
    const type = divinity.types.find((t) => t.id === r.static_id);
    for (const id of r.labels) {
      labels[id] = (labels[id] ?? 0) + 1;
      const label = divinity.labels.find((l) => l.id === id);
      if (label) {
        groups[label.groupId] = (groups[label.groupId] ?? 0) + 1;
        const effect = label.levels
          .filter(
            (l) =>
              l.needRuneQuality === type?.quality && l.needRuneLevel <= r.level,
          )
          .sort((a, b) => b.needRuneLevel - a.needRuneLevel)[0];
        const key = effect
          ? String(effect.skillId)
          : `unknown:${id}:${r.level}:${type?.quality}`;
        effectLevels[key] = (effectLevels[key] ?? 0) + 1;
      }
    }
    if (r.light) lights.push(String(type?.lightId ?? `unknown:${r.uid}`));
  }
  return {
    labels,
    groups,
    effectLevels,
    lights: lights.sort(),
    suits: divinity.suits.filter((s) => (groups[s.groupId] ?? 0) >= s.needNum),
  };
}
const signature = (n: Record<string, number>) =>
  JSON.stringify(Object.entries(n).sort(([a], [b]) => a.localeCompare(b)));

/** Item stats are subtracted/added relative to the final historical panel.
 * Unknown conversions/changed traits are retained as explicit omissions, never
 * interpreted as zero-effect or as proof that a candidate is stronger. */
export function projectWorkbenchRunes(
  profile: CharacterReview,
  preset: CharacterPreset,
  anchor: Build,
  selected: readonly CapturedRune[],
  divinity: DivinityCatalog,
  changes: TrialChanges,
  extraRawDelta: Record<number, number> = {},
  primary: { intIncreasePercent?: number } = {},
) {
  if (selected.length !== 8 || new Set(selected.map((r) => r.uid)).size !== 8)
    throw Error("ต้องเลือก Divinity ครบ8ช่องและไม่ซ้ำชิ้น");
  if (!Object.values(changes).every(Number.isFinite))
    throw Error("ผลต่างสแตทไม่ถูกต้อง");
  for (let i = 0; i < 8; i++) {
    const owned = profile.ownedRunes.find((r) => r.uid === selected[i].uid);
    if (
      !owned ||
      JSON.stringify(owned.attributes) !==
        JSON.stringify(selected[i].attributes) ||
      owned.static_id !== selected[i].static_id ||
      owned.level !== selected[i].level ||
      owned.light !== selected[i].light ||
      JSON.stringify(owned.labels) !== JSON.stringify(selected[i].labels) ||
      divinity.types.find((t) => t.id === owned.static_id)?.part !== i + 1
    )
      throw Error("ชิ้นที่เลือกไม่ตรงคลังหรือใส่ผิดช่อง");
  }
  const model = preset.percentCalibration?.conditionalStatModel;
  if (
    !model ||
    anchor.stats.patk !== profileStat(preset, 10) ||
    anchor.stats.dex !== profileStat(preset, 5)
  )
    throw Error("ฐาน Large กับตัวคูณไม่ตรงกัน");
  const before = rawTotals(preset.runes),
    after = rawTotals(selected),
    rawDelta: Record<number, number> = {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const delta = (after[+id] ?? 0) - (before[+id] ?? 0);
    if (Math.abs(delta) > 1e-7) rawDelta[+id] = delta;
  }
  for (const [id, value] of Object.entries(extraRawDelta)) {
    if (!Number.isFinite(value)) throw Error("ผลต่าง Enchant ไม่ถูกต้อง");
    rawDelta[+id] = (rawDelta[+id] ?? 0) + value;
    if (Math.abs(rawDelta[+id]) < 1e-7) delete rawDelta[+id];
  }
  const notes: string[] = [];
  const oldTraits = runeTraits(preset.runes, divinity),
    traits = runeTraits(selected, divinity);
  if (signature(oldTraits.effectLevels) !== signature(traits.effectLevels))
    notes.push(
      "แท็กเปลี่ยน: ผลต่างสกิลของแท็กยังไม่รวม ตัวเลขเป็นผลเฉพาะสแตทที่แปลงได้",
    );
  if (
    oldTraits.suits.map((s) => s.id).join() !==
    traits.suits.map((s) => s.id).join()
  )
    notes.push("โบนัสเซตแท็กเปลี่ยน: ยังไม่รวมผลต่างเซต");
  if (oldTraits.lights.join() !== traits.lights.join())
    notes.push(
      "แสงรัศมีเปลี่ยน: รวมผลต่าง Reaper ถาวร5%แล้ว; แสงชั่วคราวใช้ตัวเลือกช่วงทำงาน ยังไม่จำลอง uptime และแสงอื่น",
    );
  if (
    selected.some((r, i) => {
      const old = preset.runes.find((p) => p.slot === i + 1)!;
      return (
        old.level !== r.level ||
        divinity.types.find((t) => t.id === old.static_id)?.quality !==
          divinity.types.find((t) => t.id === r.static_id)?.quality
      );
    })
  )
    notes.push(
      "เกรด/ระดับชิ้นเปลี่ยน: รวมสแตทบนชิ้นแล้ว แต่ผลปลุกพลังที่อาจเปลี่ยนยังไม่รวม",
    );
  const projected = predictAttackStatSwap({
    dex: anchor.stats.dex,
    patk: anchor.stats.patk,
    dexBucket: model.dexBucket,
    atkBucket: model.atkBucket,
    dexAtkCoefficient: model.dexAtkCoefficient,
    flatDexDelta: rawDelta[5] ?? 0,
    dexPercentDelta: rawDelta[309] ?? 0,
    flatAtkDelta: rawDelta[10] ?? 0,
    atkPercentDelta: (rawDelta[49] ?? 0) + changes.increaseAtkPoints / 100,
  });
  const build = structuredClone(anchor);
  // The captured panel already contains the equipped light's permanent race
  // bonus. Item main/deputy attributes do not contain it (runelight skill21077).
  // Apply only the difference; never add it again to an unchanged loadout.
  const scytheCount = (runes: readonly CapturedRune[]) =>
    runes.filter(
      (r) =>
        r.light &&
        divinity.types.find((t) => t.id === r.static_id)?.lightId === 8,
    ).length;
  const scytheRaceDelta =
    5 * (scytheCount(selected) - scytheCount(preset.runes));
  build.stats.bonusRace += scytheRaceDelta;
  if (scytheRaceDelta)
    notes.push(
      `Reaper ถาวร: Bonus DMG ต่อทุกเผ่า ${scytheRaceDelta > 0 ? "+" : ""}${scytheRaceDelta} จุดเปอร์เซ็นต์ ตามคำอธิบายแสง; ฐานเดิมมีโบนัสนี้อยู่แล้ว`,
    );
  const itemInt = projectReferenceInt({
    finalInt: anchor.stats.int,
    flatDelta: rawDelta[4] ?? 0,
    percentDelta: rawDelta[308] ?? 0,
    increasePercent: primary.intIncreasePercent,
  });
  const nextInt = itemInt + changes.finalInt;
  if (rawDelta[4] || rawDelta[308])
    notes.push(
      `INT จากของ: ใช้ Increase INT เดิม ${primary.intIncreasePercent}% ที่ระบุ; ย้อนจาก INT ไฟนอลแล้วปัดลงตามชีต เศษก่อนปัดของฐานเดิมไม่ถูกเก็บไว้ จึงยังมีข้อจำกัดใกล้ขอบปัดเศษ`,
    );
  // Workbook InputTally!K99 has no Steel Crow INT→P.ATK term. Input3!N15
  // grants only Nature's excess-INT-over3000 term. Keep the existing panel,
  // project the source-defined delta, and do not add the old client fallback.
  const intAttackDelta =
    (anchor.skillLevels["1513003"] ?? 0) > 0
      ? 4 * (Math.max(0, nextInt - 3000) - Math.max(0, anchor.stats.int - 3000))
      : 0;
  build.stats.dex = projected.dex + changes.finalDex;
  build.stats.patk =
    (projected.patk +
      changes.finalDex * model.dexAtkCoefficient * projected.atkBucket +
      intAttackDelta * projected.atkBucket +
      changes.finalAtk) *
    (1 + changes.finalAtkPercent / 100);
  build.stats.int = nextInt;
  build.stats.atkMultiplier = projected.atkBucket;
  build.stats.increaseDex = (projected.dexBucket - 1) * 100;
  build.mechanics.finalPhysicalPenetration =
    (profileStat(preset, 314) ?? 0) + (rawDelta[314] ?? 0) * 100;
  const targetRace = RACES.indexOf(build.bonusRaceTarget),
    targetElement = WB_ELEMENTS.indexOf(build.bonusElementTarget);
  const mappings = [
    [22, "critDamage", 100],
    [71, "finalPhysicalBonus", 100],
    [19, "finalDamageBonus", 100],
    [301, "physicalBonus", 1],
    [377, "physicalBonusPercent", 100],
    [146 + WB_ELEMENTS.indexOf(build.attackElement), "elementEnhance", 100],
    [146, "neutralEnhance", 100],
    [{ Large: 120, Medium: 121, Small: 122 }[preset.size], "sizeEnhance", 100],
    [100 + targetRace, "bonusRace", 100],
    [110 + targetElement, "bonusElement", 100],
  ] as const;
  for (const [id, key, scale] of mappings)
    build.stats[key] += (rawDelta[id] ?? 0) * scale;
  for (const [key, n] of Object.entries({
    critDamage: changes.crit,
    neutralEnhance: changes.neutral,
    sizeEnhance: changes.size,
    bonusRace: changes.race,
    finalPhysicalBonus: changes.finalPhysical,
    finalDamageBonus: changes.finalDamage,
  }))
    build.stats[key as keyof Build["stats"]] += n;
  if (build.attackElement === "Neutral")
    build.stats.elementEnhance += changes.neutral;
  if (
    ["Brute", "Fish", "Insect"].includes(build.bonusRaceTarget) &&
    (build.skillLevels["1510121"] ?? 0) > 0
  ) {
    // Input3!N6: baseline10% + capped DEX growth50%. Only apply the delta;
    // the acquired final panel already contains the original skill bonus.
    const beastBane = (dex: number) => 10 + Math.min(dex / 80, 50);
    build.stats.bonusRace +=
      beastBane(build.stats.dex) - beastBane(anchor.stats.dex);
  }
  const known = new Set([
    4,
    308,
    5,
    10,
    49,
    309,
    314,
    334,
    22,
    71,
    19,
    301,
    377,
    ...Array.from({ length: 10 }, (_, i) => 100 + i),
    ...Array.from({ length: 10 }, (_, i) => 110 + i),
    120,
    121,
    122,
    ...Array.from({ length: 10 }, (_, i) => 146 + i),
  ]);
  for (const id of Object.keys(rawDelta)
    .map(Number)
    .filter((id) => !known.has(id))) {
    const label = [...preset.runes, ...selected]
      .flatMap((r) => r.attributes ?? [])
      .find((a) => a.attrId === id);
    notes.push(
      `ยังไม่แปลงผลต่าง ${profileName(label?.name ?? null, id)} ${rawDelta[id] > 0 ? "+" : ""}${Number((rawDelta[id] * (label?.isPercentage ? 100 : 1)).toFixed(4))}${label?.isPercentage ? "%" : ""} เป็นผลต่อดาเมจ`,
    );
  }
  if (
    [
      build.stats.dex,
      build.stats.int,
      build.stats.patk,
      build.stats.critDamage,
      build.stats.neutralEnhance,
      build.stats.sizeEnhance,
    ].some((n) => !Number.isFinite(n) || n < 0)
  )
    throw Error("สแตทหลังเปลี่ยนติดลบหรือเกินขอบเขต");
  // Keep all ten elements for highest-element conditions, including elements
  // that are neither the current arrow nor Neutral. Do not serialize this
  // derived vector in the user's saved trial or captured profile.
  const elementEnhancements = WB_ELEMENTS.map((element, i) =>
    element === "Neutral"
      ? build.stats.neutralEnhance
      : element === build.attackElement
        ? build.stats.elementEnhance
        : (profileStat(preset, 146 + i) ?? 0) + (rawDelta[146 + i] ?? 0) * 100,
  );
  return { build, rawDelta, notes, traits, elementEnhancements };
}

function factor(build: Build, catalog: Catalog, id: number, order: number) {
  const level = build.skillLevels[String(id)] ?? 0;
  const value = catalog.skills
    .find((s) => s.id === id)
    ?.factorsByLevel[String(level)]?.find(
      (f) => f.FactorOrder === order,
    )?.FinalFactor;
  if (value === undefined || !Number.isFinite(value))
    throw Error(`ไม่มีข้อมูลสกิล ${id} Lv.${level}`);
  return value;
}
export function applyWorkbenchBuffs(
  build: Build,
  preset: CharacterPreset,
  catalog: Catalog,
  settings: WorkbenchSettings,
  apply: boolean,
) {
  const out = structuredClone(build),
    notes: string[] = [];
  let pveMultiplier = 1;
  if (apply && settings.improve) {
    const reduction =
      out.targetReductionOverride ??
      catalog.targets.find((t) => t.id === out.targetId)?.finalPdmgRed ??
      0;
    const ignore =
      Math.min(100, Math.max(0, factor(out, catalog, 1500125, 1))) / 100;
    out.targetReductionOverride = reduction - ignore;
    notes.push(
      `Improve Concentration: หัก Target Final P.DMG RED ${Math.round(ignore * 100)} จุดเปอร์เซ็นต์ ตามกลุ่มตัวคูณในชีต; ลงผลครั้งเดียว`,
    );
  }
  const scale = referenceBuffScale(build, catalog, settings);
  if (apply && settings.spooky) {
    notes.push(
      settings.buffMode === "active"
        ? "Spooky Lamp · Elegy: บัฟ40% เข้าวง Damage Increase ร่วม True Sight ตามชีต; วงโจมตีแสดงแยกตามค่าเฉลี่ย1ครั้ง/40วิ"
        : `Spooky Lamp · Elegy: ระดับอ้างอิง${settings.spookyLevel ?? 5}, บัฟเฉลี่ย${40 * scale.spooky}% เข้าวง Damage Increase; วงโจมตีแสดงแยก ไม่บวกสแตทสปิริตถาวรซ้ำ`,
    );
  }
  if (apply && settings.trueSight) {
    // Input3!N8/P8 are the workbook's fixed P.ATK/Crit branch for this
    // Longbow comparison, not the previous speculative PEN branch.
    const atkPoints = factor(out, catalog, 1511124, 3) * scale.trueSight;
    out.stats.patk = Math.floor(
      (out.stats.patk * (out.stats.atkMultiplier + atkPoints / 100)) /
        out.stats.atkMultiplier,
    );
    out.stats.atkMultiplier += atkPoints / 100;
    out.stats.critDamage += factor(out, catalog, 1511124, 4) * scale.trueSight;
    const shadowLv = out.mechanics.shadowNodeLevels["15000225"];
    if (shadowLv) {
      const v = catalog.mechanics?.shadowNodes
        .find((n) => n.id === 15000225)
        ?.factorsByLevel[String(shadowLv)]?.find((f) => f.order === 2)?.value;
      if (v === null || v === undefined)
        throw Error("ไม่มี factor Shadow True Sight");
      out.stats.finalPhysicalBonus += v * scale.trueSight;
    }
    notes.push(
      settings.buffMode === "active"
        ? "True Sight: ช่วงบัฟทำงาน P.ATK เข้าวง Increase P.ATK; ดาเมจมอนสเตอร์บวกร่วม Focused Shot ตามชีต"
        : `True Sight: ค่าเฉลี่ยตามชีต (${20 + (scale.trueSight * 40 - 20)} / 40) ของโบนัสช่วงทำงาน; ดาเมจมอนสเตอร์บวกร่วม Focused Shot`,
    );
  }
  if (apply && settings.array)
    notes.push(
      settings.buffMode === "active"
        ? "Elemental Arrow Array: ใช้ coefficient สกิล20% ช่วงทำงาน; ตามวงตัวคูณชีตใช้กับลูกธนู/Owl/Shadow/Precision ไม่เพิ่มนก/หมา"
        : "Elemental Arrow Array: ใช้ค่าอ้างอิง7% จาก Output!AE38 เป็นตัวคูณแยกของลูกธนู/Owl/Shadow/Precision ไม่เพิ่มนก/หมา",
    );
  pveMultiplier = 1 + referenceDamageIncrease(build, catalog, settings, apply);
  return { build: out, pveMultiplier, notes };
}

/** Source-sheet arithmetic with deterministic expected proc/state transitions. */
export function expectedWorkbenchDamage(
  build: Build,
  catalog: Catalog,
  settings: WorkbenchSettings,
  scenario: ReturnType<typeof workbenchAnchor>["scenario"],
  pveMultiplier = 1,
  buffsActive = false,
  onEmit?: (time: number, id: string, count: number, damage: number) => void,
): ExpectedDamage {
  return referenceWorkbenchExpectation(
    build,
    catalog,
    settings,
    scenario.finalCritPanel,
    pveMultiplier,
    buffsActive,
    onEmit,
  );
}
