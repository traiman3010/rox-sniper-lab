import type { Build, Catalog } from "./types";
import { elementCounter } from "./damage";
import type { WorkbenchSettings } from "./large-workbench";

// Arang v3.01: research/arang-raw-20261017/formula-review.json.
// Damage formulas follow the supplied workbook. Cadence/crit and observed
// event timing remain separate comparison inputs, not replacement formulas.
export const WORKBENCH_MODEL_REVISION =
  "large-workbench-v7-stat-enchant-reference";

export function referenceFactor(
  build: Build,
  catalog: Catalog,
  id: number,
  order: number,
  level = build.skillLevels[String(id)] ?? 0,
) {
  const n = catalog.skills
    .find((s) => s.id === id)
    ?.factorsByLevel[String(level)]?.find(
      (f) => f.FactorOrder === order,
    )?.FinalFactor;
  if (!level || n === undefined || !Number.isFinite(n))
    throw Error(`ไม่มี factor สกิล ${id} Lv.${level} order${order}`);
  // Owl's Eye: 100% + 20%/level (training B1/B1b); the table is wrong below Lv.10.
  if (id === 1500123 && order === 1) return 100 + 20 * level;
  return n;
}

export function referenceShadow(
  build: Build,
  catalog: Catalog,
  id: number,
  order: number,
) {
  const level = build.mechanics.shadowNodeLevels[String(id)] ?? 0;
  if (!level) return 0;
  const n = catalog.mechanics?.shadowNodes
    .find((s) => s.id === id)
    ?.factorsByLevel[String(level)]?.find((f) => f.order === order)?.value;
  if (n === undefined || n === null || !Number.isFinite(n))
    throw Error(`ไม่มี factor Shadow ${id} Lv.${level} order${order}`);
  return n;
}

export function referenceBirdRaw(build: Build, catalog: Catalog, id: number) {
  const { dex, int } = build.stats;
  const hawk =
    build.job === 1513 && (build.skillLevels["1513002"] ?? 0) > 0 && dex > int;
  // Output!U15: the later user instruction supersedes the previous INT-only
  // choice and restores the workbook's MAX(DEX,INT).
  const crow =
    referenceFactor(build, catalog, 1510124, 1) +
    (Math.max(dex, int) * referenceFactor(build, catalog, 1510124, 2)) / 100;
  const basis = crow + ((hawk ? dex : int) / 8) ** 1.8 + (hawk ? int : dex) * 2;
  const hawkOrder: Record<number, number> = {
    1510122: 3,
    1510123: 4,
    1511121: 5,
    1513001: 6,
  };
  if (!hawkOrder[id]) throw Error("สกิลนี้ไม่ใช่นกที่รองรับ");
  const ordinary = referenceFactor(build, catalog, id, 1);
  const coefficient = hawk
    ? referenceFactor(build, catalog, 1513002, hawkOrder[id])
    : ordinary;
  const flat =
    hawk || id === 1513001 ? 0 : referenceFactor(build, catalog, id, 2);
  // Output!U8 literally adds Input3!F49+F51 before its floor. Wild
  // Awakening F53+F55 is linked in PvP AL25, but absent from PvE AL8.
  const shadowLevel = (node: number) =>
    build.mechanics.shadowNodeLevels[String(node)] ?? 0;
  const first = shadowLevel(15000222),
    second = shadowLevel(15000224);
  const falconExtra =
    id === 1510122
      ? (first ? (4 + 2 * first) / 100 : 0) +
        (second ? (8 + 4 * second) / 100 : 0)
      : 0;
  return Math.floor(basis * coefficient + flat + falconExtra);
}

/** Input3!F61/N10 and Output!J28. The scheduler supplies the stack snapshot
 * instead of importing the workbook's saved average-stack setting. */
export function referenceAceProfile(build: Build) {
  const learned = (build.skillLevels["1511133"] ?? 0) > 0;
  const shadowLevel = build.mechanics.shadowNodeLevels["15000230"] ?? 0;
  return {
    cap: learned ? Math.floor(4 + 0.5 * shadowLevel) : 0,
    perStack: learned
      ? 0.05 + (shadowLevel ? (1 + 0.4 * shadowLevel) / 100 : 0)
      : 0,
  };
}

export function referenceBuffScale(
  build: Build,
  catalog: Catalog,
  settings: WorkbenchSettings,
) {
  const spookyLevel = settings.spookyLevel ?? 5; // Input3!K18 saved reference input.
  if (!Number.isInteger(spookyLevel) || spookyLevel < 0 || spookyLevel > 5)
    throw Error("ระดับ Spooky Lamp ต้องอยู่ระหว่าง0–5");
  if (settings.buffMode === "active") return { trueSight: 1, spooky: 1 };
  const duration =
    referenceShadow(build, catalog, 15000225, 1) +
    referenceShadow(build, catalog, 15000227, 1);
  // Input3!N8/P8/X8 and N18. Raw active coefficients are not averaged twice.
  return {
    trueSight: Math.min(1, (20 + duration) / 40),
    spooky: (spookyLevel === 5 ? 24 : 12) / 40,
  };
}

export function referenceDamageIncrease(
  build: Build,
  catalog: Catalog,
  settings: WorkbenchSettings,
  active: boolean,
) {
  if (!active) return 0;
  const scale = referenceBuffScale(build, catalog, settings);
  return (
    (settings.trueSight
      ? (referenceFactor(build, catalog, 1511124, 1) / 100) * scale.trueSight
      : 0) + (settings.spooky ? 0.4 * scale.spooky : 0)
  );
}

export interface ReferencePacket {
  raw: number;
  beast: boolean;
  neutral?: boolean;
  critical: boolean;
  damageIncrease: number;
  focused: number;
  array: number;
  reductionPoints?: number;
  beastBonus?: number;
  independentMultiplier?: number;
}

/** Output!AL4/AL8: round the critical base, then multiply the distinct groups.
 * Focused and Array are absent from the reference beast rows. */
export function referencePacketHit(
  build: Build,
  catalog: Catalog,
  packet: ReferencePacket,
) {
  const target = catalog.targets.find((t) => t.id === build.targetId);
  if (!target) throw Error("ไม่พบเป้าหมาย");
  const s = build.stats;
  const neutral = packet.beast || packet.neutral;
  const element = neutral ? "Neutral" : build.attackElement;
  const size = build.targetSizeOverride ?? target.size;
  const initialSize = packet.beast ? 1 : size === "Large" ? 0.75 : 1;
  // InputTally!Q103 rounds the flat P.DMG pool before AL4/AL8's inner floor.
  const flat =
    Math.floor(s.physicalBonus * (1 + s.physicalBonusPercent / 100)) -
    s.physicalReduction;
  const critical = packet.critical
    ? Math.max(0, (s.critDamage - s.critReduction) / 100)
    : 1;
  const raw = Math.max(0, Math.floor(packet.raw * critical + flat));
  const reduction = build.targetReductionOverride ?? target.finalPdmgRed;
  // Training D1: net = bonus - reduction; 1 + net, or 1 / (1 - net) when negative.
  const net =
    s.finalPhysicalBonus / 100 - reduction + (packet.reductionPoints ?? 0) / 100;
  const factors = [
    net >= 0 ? 1 + net : 1 / (1 - net),
    elementCounter(catalog, element, target.element, build.bossRule) +
      (neutral ? s.neutralEnhance : s.elementEnhance) / 100,
    1 +
      (build.bonusElementTarget === target.element ? s.bonusElement : 0) / 100,
    1 + (build.bonusRaceTarget === target.race ? s.bonusRace : 0) / 100,
    1 + (s.finalDamageBonus - s.finalDamageReduction) / 100,
    initialSize + s.sizeEnhance / 100,
    1 + packet.damageIncrease + (packet.beast ? 0 : packet.focused),
    packet.beast ? 1 : 1 + packet.array,
    packet.beast ? 1 + (packet.beastBonus ?? 0) : 1,
    packet.independentMultiplier ?? 1,
  ];
  const hit = Math.floor(raw * factors.reduce((n, f) => n * Math.max(0, f), 1));
  if (!Number.isFinite(hit)) throw Error("สูตรดาเมจเกินขอบเขต");
  return hit;
}

export function referenceShadowAttack(
  build: Build,
  catalog: Catalog,
  ids: number[],
  skill: number,
) {
  const selected = ids.filter(
    (id) => (build.mechanics.shadowNodeLevels[String(id)] ?? 0) > 0,
  );
  if (selected.length === 0) return null;
  if (selected.length !== 1) throw Error("เลือก Shadow สกิลเดียวกันซ้ำ");
  const id = selected[0];
  const level = referenceShadow(build, catalog, id, 2);
  return {
    nodeId: id,
    chance: referenceShadow(build, catalog, id, 1) / 100,
    level,
    raw: Math.floor(
      (build.stats.patk * referenceFactor(build, catalog, skill, 1, level)) /
        100 +
        referenceFactor(build, catalog, skill, 2, level),
    ),
  };
}
