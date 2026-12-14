import type { CharacterPreset, CapturedRune } from "./character-profile";
import { profileStat } from "./character-profile";
import type { DivinityCatalog } from "./divinity-comparison";
import type { Catalog, Target } from "./types";
import { critDamage } from "./damage";
import { defaultBuild } from "./model";

export type RuneHitScenario = {
  target: Target;
  attackElement: string;
  bossRule: boolean;
  targetCritReduction: number;
  targetFinalDamageReduction: number;
};
export type RuneProjection =
  | {
      supported: true;
      dex: number;
      patk: number;
      criticalHit: number;
      rawDelta: Record<number, number>;
    }
  | { supported: false; reason: string };
const held = [1, 2, 3, 4, 6, 11, 305, 306, 307, 308, 310, 32, 33, 43, 45];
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
const almostZero = (n: number) => Math.abs(n) < 1e-7;

export function predictAttackStatSwap(input: {
  dex: number;
  patk: number;
  dexBucket: number;
  atkBucket: number;
  dexAtkCoefficient: number;
  flatDexDelta: number;
  dexPercentDelta: number;
  flatAtkDelta: number;
  atkPercentDelta: number;
}) {
  if (
    !Object.values(input).every(Number.isFinite) ||
    input.dexBucket <= 0 ||
    input.atkBucket <= 0 ||
    input.dex < 0 ||
    input.patk < 0
  )
    throw Error("ข้อมูลสแตท/ตัวคูณไม่ถูกต้อง");
  const dexBucket = input.dexBucket + input.dexPercentDelta,
    atkBucket = input.atkBucket + input.atkPercentDelta;
  if (dexBucket <= 0 || atkBucket <= 0)
    throw Error("ตัวคูณหลังสลับต้องมากกว่าศูนย์");
  const dex = (input.dex / input.dexBucket + input.flatDexDelta) * dexBucket;
  const patk =
    (input.patk / input.atkBucket +
      input.flatAtkDelta +
      (dex - input.dex) * input.dexAtkCoefficient) *
    atkBucket;
  if (dex < 0 || patk < 0 || !Number.isFinite(patk))
    throw Error("ผลสลับเกินสแตทฐาน");
  return { dex, patk, dexBucket, atkBucket };
}

function totals(runes: readonly Readonly<CapturedRune>[]) {
  const values: Record<number, number> = {};
  for (const r of runes) {
    if (!r.attributes?.length) throw Error(`ไม่มีค่าของ Divinity UID ${r.uid}`);
    for (const a of r.attributes) {
      if (a.rawValue === undefined || !Number.isFinite(a.rawValue))
        throw Error("ต้องใช้ค่าดิบที่ผูกกับตารางของทุกชิ้น");
      values[a.attrId] = (values[a.attrId] ?? 0) + a.rawValue;
    }
  }
  return values;
}
function labelSkills(
  runes: readonly Readonly<CapturedRune>[],
  catalog: DivinityCatalog,
) {
  const counts: Record<string, number> = {};
  for (const r of runes) {
    const type = catalog.types.find((t) => t.id === r.static_id);
    if (!type) throw Error("ชนิด Divinity ไม่อยู่ในตาราง");
    for (const id of r.labels) {
      const label = catalog.labels.find((l) => l.id === id);
      const level = label?.levels
        .filter(
          (l) =>
            l.needRuneQuality === type.quality && l.needRuneLevel <= r.level,
        )
        .sort((a, b) => b.needRuneLevel - a.needRuneLevel)[0];
      if (!level) throw Error("ระดับเอฟเฟคแท็กยังไม่ผูกกับตาราง");
      counts[level.skillId] = (counts[level.skillId] ?? 0) + 1;
    }
  }
  return JSON.stringify(
    Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
  );
}

/** Conditional local model; supports a constrained crit-hit search only.
 * Unknown primary/HP conversions and changed label skills never become zero.
 * The native/server49/309 totals and full DPS remain unverified. */
export function createOwnedRuneStatModel(
  preset: CharacterPreset,
  catalog: DivinityCatalog,
  combat: Pick<Catalog, "elements" | "cards">,
  scenario: RuneHitScenario,
) {
  if (
    !elements.includes(scenario.attackElement) ||
    !elements.includes(scenario.target.element) ||
    !races.includes(scenario.target.race)
  )
    throw Error("ธาตุหรือเผ่าเป้าหมายยังไม่รองรับ");
  if (
    scenario.target.size !== preset.size ||
    !Number.isFinite(scenario.target.finalPdmgRed) ||
    scenario.target.finalPdmgRed < 0
  )
    throw Error("ขนาดหรือค่าลดดาเมจเป้าหมายไม่ตรงกับขอบเขต");
  if (
    ![scenario.targetCritReduction, scenario.targetFinalDamageReduction].every(
      (n) => Number.isFinite(n) && n >= 0,
    )
  )
    throw Error("ค่าลดดาเมจเป้าหมายไม่ถูกต้อง");
  if (
    preset.gear
      ?.flatMap((g) => [...g.cards, ...g.extraCards])
      .some((card) =>
        combat.cards
          .find((c) => c.id === card.id)
          ?.effects.some((e) => e.typeId === 3),
      )
  )
    throw Error("มีการ์ด IgnoreSize: ต้องตรวจกลไกขนาดก่อนใช้โมเดลนี้");
  const calibration = preset.percentCalibration;
  if (!calibration || preset.size !== "Large")
    throw Error("ชุดนี้ยังไม่มีการสอบเทียบเปอร์เซ็นต์ของตัวเอง");
  const model = calibration.conditionalStatModel;
  if (
    ![model.atkBucket, model.dexBucket, model.dexAtkCoefficient].every(
      (n) => Number.isFinite(n) && n > 0,
    )
  )
    throw Error("ค่าตัวคูณสอบเทียบไม่ถูกต้อง");
  const original = totals(preset.runes),
    signature = labelSkills(preset.runes, catalog);
  const stat = (id: number) => {
    const n = profileStat(preset, id);
    if (n === undefined || !Number.isFinite(n))
      throw Error(`ยังไม่พบสแตท ${id}`);
    return n;
  };
  const dex = stat(5),
    patk = stat(10);
  const b = defaultBuild();
  b.job = preset.job ?? 1513;
  b.attackElement = scenario.attackElement;
  b.bossRule = scenario.bossRule;
  b.stats = {
    ...b.stats,
    patk,
    dex,
    atkMultiplier: model.atkBucket,
    increaseDex: (model.dexBucket - 1) * 100,
    critDamage: stat(22),
    critReduction: scenario.targetCritReduction,
    finalPhysicalBonus: stat(71),
    physicalBonus: stat(301),
    physicalBonusPercent: stat(377),
    physicalReduction: 0,
    finalDamageBonus: stat(19),
    finalDamageReduction: scenario.targetFinalDamageReduction,
    elementEnhance: stat(146 + elements.indexOf(scenario.attackElement)),
    sizeEnhance: stat({ Large: 120, Medium: 121, Small: 122 }[preset.size]),
    bonusElement: stat(110 + elements.indexOf(scenario.target.element)),
    bonusRace: stat(100 + races.indexOf(scenario.target.race)),
  };
  b.bonusElementTarget = scenario.target.element;
  b.bonusRaceTarget = scenario.target.race;
  const target = { ...scenario.target, size: preset.size };
  return (runes: readonly Readonly<CapturedRune>[]): RuneProjection => {
    if (runes.length !== 8)
      return { supported: false, reason: "ต้องเปรียบเทียบชุดครบ8ช่อง" };
    for (let i = 0; i < 8; i++) {
      const old = preset.runes.find((r) => r.slot === i + 1),
        next = runes[i];
      if (
        !old ||
        next.level !== old.level ||
        catalog.types.find((t) => t.id === next.static_id)?.quality !==
          catalog.types.find((t) => t.id === old.static_id)?.quality
      )
        return {
          supported: false,
          reason: "เกรด/เลเวล Divinity เปลี่ยน: ผลปลุกพลังยังไม่มีโมเดลครบ",
        };
    }
    if (labelSkills(runes, catalog) !== signature)
      return {
        supported: false,
        reason: "เอฟเฟค/เลเวลแท็กเปลี่ยนและยังไม่มีสูตรสำหรับผลต่างนั้น",
      };
    const next = totals(runes),
      delta: Record<number, number> = {};
    for (const key of new Set([
      ...Object.keys(original),
      ...Object.keys(next),
    ])) {
      const id = Number(key);
      const n = (next[id] ?? 0) - (original[id] ?? 0);
      if (!almostZero(n)) delta[id] = n;
    }
    const unresolved = held.filter((id) => !almostZero(delta[id] ?? 0));
    if (unresolved.length)
      return {
        supported: false,
        reason: `สแตทที่ยังไม่มีโมเดลผลต่างครบ: ${unresolved.map((id) => preset.stats.find((s) => s.id === id)?.name?.th || [...preset.runes, ...runes].flatMap((r) => r.attributes ?? []).find((a) => a.attrId === id)?.name.en || `ID ${id}`).join(" / ")}`,
      };
    let projected: ReturnType<typeof predictAttackStatSwap>;
    try {
      projected = predictAttackStatSwap({
        dex,
        patk,
        dexBucket: model.dexBucket,
        atkBucket: model.atkBucket,
        dexAtkCoefficient: model.dexAtkCoefficient,
        flatDexDelta: delta[5] ?? 0,
        dexPercentDelta: delta[309] ?? 0,
        flatAtkDelta: delta[10] ?? 0,
        atkPercentDelta: delta[49] ?? 0,
      });
    } catch (e) {
      return {
        supported: false,
        reason: e instanceof Error ? e.message : String(e),
      };
    }
    const { dex: nextDex, patk: nextPatk, dexBucket, atkBucket } = projected;
    const stats = {
      ...b.stats,
      patk: nextPatk,
      dex: nextDex,
      atkMultiplier: atkBucket,
      increaseDex: (dexBucket - 1) * 100,
    };
    for (const [id, key] of [
      [22, "critDamage"],
      [71, "finalPhysicalBonus"],
      [19, "finalDamageBonus"],
      [301, "physicalBonus"],
      [377, "physicalBonusPercent"],
      [146 + elements.indexOf(scenario.attackElement), "elementEnhance"],
      [{ Large: 120, Medium: 121, Small: 122 }[preset.size], "sizeEnhance"],
      [110 + elements.indexOf(target.element), "bonusElement"],
      [100 + races.indexOf(target.race), "bonusRace"],
    ] as const) {
      stats[key] += (delta[id] ?? 0) * (id === 301 ? 1 : 100);
    }
    const result = critDamage({ ...b, stats }, combat as Catalog, target);
    return {
      supported: true,
      dex: nextDex,
      patk: nextPatk,
      criticalHit: result.hit,
      rawDelta: delta,
    };
  };
}
