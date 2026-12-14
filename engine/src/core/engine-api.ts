// Public engine API for the Sniper Lab UI (sniper-lab/docs/ENGINE-CONTRACT.md).
// The UI imports only this file from src/core. Every function is pure.
import type { Catalog as CoreCatalog } from "./types";
import { loadCatalog as loadCoreCatalog } from "./catalog";
import { elementCounter } from "./damage";
import bossTargets from "../../../data/boss-targets.json";
import {
  ACE_TIERS,
  BLEED_CHANCE,
  BLEED_PCT,
  BLEED_TICKS,
  DEFAULT_ATTACK_RATE,
  DS_CADENCE,
  FALCONRY_PER_NORMAL,
  FA_COOLDOWN,
  FS_CADENCE,
  HAWK_ACTIVE,
  HAWK_ACTIVE_SHARE,
  HIT_CAP,
  MARK_MAX,
  MARK_SECONDS,
  NATURE_RATE,
  NATURE_RATE_ACE,
  OWL_INTERVAL,
  PRECISION_RATE,
  PROWLING_CHANCE,
  critHit,
  falconBase,
  hitTable,
  mBeast,
  mNormal,
  markMultiplier,
  type HitLevels,
  type HitPanel,
  type HitTable,
  type HitTarget,
  type TargetSize,
} from "./measured";
import {
  ACE_MODELS,
  ALIEN_CHANCE,
  ALIEN_COOLDOWN,
  ALIEN_MULT,
  ALIEN_SECONDS,
  BOSS_SET_CHANCE,
  BOSS_SET_COOLDOWN,
  BOSS_SET_MULT,
  BOSS_SET_SECONDS,
  CECIL_CHANCE,
  CECIL_COOLDOWN,
  CECIL_MULT,
  CECIL_SECONDS,
  SEE_THROUGH_CHANCE,
  SEE_THROUGH_COOLDOWN,
  SEE_THROUGH_IGNORE,
  SEE_THROUGH_MULT,
  SEE_THROUGH_SECONDS,
  SEE_THROUGH_STACKS,
  ELEGY_MATK_WEIGHT,
  eternalChaosBase,
  eternalChaosPoints,
  eternalChaosShadowPoints,
  ARRAY_BONUS_PCT,
  ARRAY_PERIOD,
  FLASH_FDMG_PCT,
  FLASH_OFF_ELEMENT_PCT,
  FLASH_PERIOD,
  FLASH_SECONDS,
  MYSTIC_STACKS,
  NIAN_PATK_PCT,
  NIAN_PERIOD,
  NIAN_SECONDS,
  SPEAR_MULT,
  SPEAR_PERIOD,
  SPEAR_SECONDS,
  TENDER_CRIT_PCT,
  TENDER_PERIOD,
  TENDER_SECONDS,
  VESPER_STACKS,
  facewormPct,
  mysticPerStack,
  vesperPerStack,
  type AceModel,
  ARRAY_SECONDS,
  ATTACK_RATE_CAP,
  IMPROVE_IGNORE_PCT,
  PRESET_ATTACK_RATE,
  TRUE_SIGHT_CRIT_PCT,
  TRUE_SIGHT_DMG_PCT,
  TRUE_SIGHT_PATK_PCT,
  TRUE_SIGHT_PERIOD,
  TRUE_SIGHT_SECONDS,
  inWindow,
  spookyStar,
} from "./buff-model";

export { ATTACK_RATE_CAP, PRESET_ATTACK_RATE, spookyStar, facewormPct, type AceModel };

// ---------------------------------------------------------------- types

/** Keys match the in-game Details page. Percent fields are in % (390 = 390%). */
export const PANEL_KEYS = [
  "P.ATK",
  "DEX",
  "INT",
  "ASPD",
  "Final ASPD",
  "Final Crit",
  "Final P.PEN",
  "Crit DMG Bonus",
  "P.DMG Bonus",
  "Final P.DMG Bonus",
  "Final Damage Bonus",
  "Neutral Enhance",
  "Bonus DMG to Small",
  "Bonus DMG to Medium",
  "Bonus DMG to Large",
] as const;
export const RACES = [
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
] as const;
export const ELEMENTS = [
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
] as const;
/** Panel stat name -> value. Race/element bonuses use "Race: X" / "Element: X". */
export type StatPanel = Record<string, number>;

export interface GearPick {
  slot?: string;
  itemId: number;
  refine?: number;
  cards?: number[];
  enchants?: { stat: string; level: number }[];
}
export interface ShadowPick {
  id: number;
  level: number;
}
/** Effects the captured `baseStats` already contain, so they are not added twice. */
export interface PanelIncludes {
  /** Warg Rider P.ATK (follow mode) is in the panel. */
  wargRider?: boolean;
  /** True Sight P.ATK/Crit DMG is in the panel (captured with the buff up). */
  trueSight?: boolean;
  /** Beetle King card P.DMG +1920 is in the panel. */
  beetleKing?: boolean;
}
export interface SpiritPick {
  id: "spooky-lamp";
  stars: number;
  /** Spooky cooldown override (s). Unknown in game: default 40, game file row 50. */
  period?: number;
}
export interface BuildInput {
  job: number;
  /** In-game panel. Without `panelIncludes` it is read as a panel without
   * Warg Rider / True Sight P.ATK and without the buffs listed in `buffs`. */
  baseStats?: Partial<StatPanel>;
  gear: GearPick[];
  shadow: ShadowPick[];
  /** skillId -> learned level. */
  skills: Record<string, number>;
  /** Skill ids cast from the auto bar. Omitted: every learned active skill is
   * cast (legacy). A learned skill off the bar still works as a proc child,
   * e.g. Falcon Assault for Nature Friendly only. */
  autoBar?: number[];
  buffs: string[];
  pet?: { id: number; level: number } | null;
  /** Spirit skill selection; permanent spirit stats are already in the panel. */
  spirit?: SpiritPick | null;
  /** Normal attacks per second, capped at ATTACK_RATE_CAP. Omitted: 3.38
   * measured on the bare preset (regression fixtures). */
  attackRate?: number;
  panelIncludes?: PanelIncludes;
  /** In-combat gear effects the captured panel never shows. Omitted: all off,
   * Ace model from the shadow node ("shadow" when the Ace Tamer node is set). */
  combat?: CombatEffects;
  /** Hidden Increase P.ATK multiplier of `baseStats` (e.g. 6.6 on Large).
   * Added P.ATK% buffs scale P.ATK by (bucket + pct) / bucket. Omitted: 1, or
   * 1 + Warg% when the panel includes Warg (bare-preset convention). */
  patkBucket?: number;
}
/** In-combat effects measured on the Large preset (L3–L9, 24–25 Oct; DECISIONS.md). */
export interface CombatEffects {
  /** Fat Tiger [Day]+[Night] Tender: Crit DMG +200, 10 s every 20 s. */
  tender?: boolean;
  /** Divinity slot 8 Flash (target element = highest Enhance): Final DMG +84, 10 s every 24 s. */
  flash?: boolean;
  /** Divinity slot 1 Spear of Eternity Flash: separate x1.84 vs monster/MVP/Mini/Boss, 6 s every ~13 s (L10). */
  spear?: boolean;
  /** Nian Dragon [Day]: P.ATK +15% (bucket), 6 s every 18 s. */
  nian?: boolean;
  /** Faceworm Queen set: extra hit (10% + 2.2% × (refine − 5)) of each normal / Precision arrow. */
  faceworm?: boolean;
  weaponRefine?: number;
  /** Vesper set at 5 stacks; `vesperLevel` = improve level of the pieces (III = 3). */
  vesper?: boolean;
  vesperLevel?: number;
  /** Mystic Longbow at 30 stacks; `mysticLevel` = improve level (II = 2 → 6% per stack). */
  mystic?: boolean;
  mysticLevel?: number;
  /** Alien Adacic set: ×1.20 vs MVP/Mini/Boss (dummy measured ×1.20), 10 s, CD 20 s, 3% per hit. */
  alien?: boolean;
  /** Day+Night boss card set (Atlas family): ×1.20 vs MVP/Mini/Boss 10 s, CD 20 s, 10% per hit; the name labels it. */
  bossSet?: string;
  /** Neutral Enhancement added in the boss-set window (Dr. Tenma 75; others 0). */
  bossSetEnhance?: number;
  /** Ranger Cecil 3-card set: ×1.30 Neutral/Wind physical vs monsters 12 s, once per 20 s, 5% per hit. */
  cecil?: boolean;
  /** Christmas 2026 See Through card: ignore 10% Final DMG RED and ×1.10 vs MVP/Mini/Boss 10 s, once per 20 s, 20%. */
  seeThrough?: boolean;
  /** Eternal Chaos MAX (party song): Final P.DMG Bonus 30 + 4 × floor(total / 2) + 0.6 × caster INT/AGI / 50, always on. */
  eternalChaos?: boolean;
  /** Caster's higher INT or AGI; omitted = 0 (base +58 only). */
  eternalChaosStat?: number;
  /** Eternal Chaos (Shadow): Final P.DMG Bonus (12 + 6 × level) × total / 20, always on. */
  eternalChaosShadow?: boolean;
  /** Shadow skill level; omitted = 4. */
  eternalChaosShadowLevel?: number;
  /** Total Eternal Chaos skill level of both performers (both rows); omitted = 20. */
  eternalChaosTotal?: number;
  /** Ace Tamer stack model; omitted = from the shadow node. */
  ace?: AceModel;
}
export interface TargetInput {
  targetId: string;
}
export interface SimOptions {
  seconds: number;
  stacks: "zero" | "full" | "timeline";
}
export interface ResolvedStats {
  panel: StatPanel;
  /** Increase P.ATK bucket after the buffs applied here (for timed P.ATK% effects). */
  patkBucket?: number;
  sources: { stat: string; from: string; value: number }[];
  unsupported: string[];
}
export type Verified = "exact" | "approx" | "unverified";
export interface SourceRow {
  id: string;
  label: string;
  perHit: number;
  critical: boolean;
  hits: number;
  total: number;
  share: number;
  verified: Verified;
  formula: string;
  /** Share of this source's hits that land on the per-hit cap. */
  cappedShare: number;
}
export interface ShadowStatus {
  id: number;
  name: string;
  level: number;
  status: "modelled" | "in-panel" | "no-pve-damage" | "unsupported";
  verified: Verified;
  effect: string;
}
export interface BuffStatus {
  id: string;
  label: string;
  /** Fraction of the simulated time the buff is up. */
  uptime: number;
  /** Lowest label of its parts. */
  verified: Verified;
  effect: string;
  /** Each effect with its own label, e.g. True Sight P.ATK exact, Crit approx. */
  parts: { effect: string; verified: Verified }[];
}
export interface AttackRateInfo {
  requested: number;
  effective: number;
  capped: boolean;
  source: "input" | "default";
}
export interface SimResult {
  total: number;
  dps: number;
  sources: SourceRow[];
  warnings: string[];
  /** Informational notes (no-effect results, assumptions). */
  notes: string[];
  attackRate: AttackRateInfo;
  shadows: ShadowStatus[];
  buffs: BuffStatus[];
}
export interface CompareResult {
  a: SimResult;
  b: SimResult;
  perHitChange: { id: string; a: number; b: number; pct: number }[];
  totalChangePct: number;
  notes: string[];
  /** B changes ASPD or attack rate but the effective rate is unchanged at the cap. */
  aspdNoEffect: boolean;
}
export interface TargetOption {
  id: string;
  name: string;
  level: number;
  element: string;
  race: string;
  size: TargetSize;
  finalPdmgRed: number;
  boss: boolean;
  verified: Verified;
}
export interface Catalog {
  core: CoreCatalog;
  targets: TargetOption[];
  skills: { id: number; name: string; maxLevel: number }[];
  shadows: { id: number; name: string; maxLevel: number }[];
  buffs: { id: string; label: string }[];
}

// ---------------------------------------------------------------- ids

export const SKILL = {
  doubleStrafe: 1500121,
  owlsEye: 1500123,
  improveConcentration: 1500125,
  falconry: 1510122,
  blitz: 1510123,
  focusedShot: 1510133,
  falconAssault: 1511121,
  trueSight: 1511124,
  aceTamer: 1511133,
  wargRider: 1512001,
  wargBite: 1512003,
  prowlingWolf: 1512004,
  precision: 1512009,
  boomerang: 1513001,
  hawkMastery: 1513002,
  natureFriendly: 1513003,
  wolfFang: 1513004,
  elementalArrowArray: 1513011,
} as const;
export const SHADOW = {
  doubleStrafeI: 15000217,
  improveConcentrationI: 15000218,
  doubleStrafeII: 15000219,
  improveConcentrationII: 15000220,
  focusedShotI: 15000221,
  falconryMasteryI: 15000222,
  focusedShotII: 15000223,
  falconryMasteryII: 15000224,
  trueSightI: 15000225,
  wildAwakeningI: 15000226,
  trueSightII: 15000227,
  wildAwakeningII: 15000228,
  aceTamer: 15000230,
  prowlingWolf: 15000233,
  natureFriendlyI: 15000258,
} as const;
/** Nodes with no PvE single-target damage effect (CC, PvP, shield, traps). */
const NO_PVE_DAMAGE: Record<number, string> = {
  15000220: "Physical Lifesteal",
  15000229: "Elemental Trap",
  15000231: "Spring Trap",
  15000232: "Detect",
  15000234: "Splitting Arrows (splash; เป้าเดียวไม่มีผล)",
  15000235: "Elemental Trap",
  15000236: "PvP Final P.DMG / ลดดาเมจที่รับ",
  15000257: "Slow / miss / heal reduction",
  15000259: "Hawk Rush shield",
  15000260: "Stun ใน Elemental Arrow Array",
};
export const BUFF = {
  trueSight: "true-sight",
  beetleKing: "beetle-king",
  improveConcentration: "improve-concentration",
  elementalArrowArray: "elemental-arrow-array",
  spookyLamp: "spooky-lamp",
} as const;
const BEETLE_KING_CARD = 10101123;
const BEETLE_KING_PDMG = 1920;
const BUFF_LIST = [
  { id: BUFF.trueSight, label: "True Sight (P.ATK +50%, Crit DMG +100%, ดาเมจ +20%)" },
  { id: BUFF.beetleKing, label: "Beetle King (P.DMG +1920)" },
  { id: BUFF.improveConcentration, label: "Improve Concentration (เพิกเฉย Final P.DMG RED 50%)" },
  { id: BUFF.elementalArrowArray, label: "Elemental Arrow Array (ดาเมจ Neutral +20%)" },
  { id: BUFF.spookyLamp, label: "Spooky Lamp (ดาเมจต่อมอนสเตอร์ +40%)" },
];

// ---------------------------------------------------------------- catalog

const BOSS_IDS = new Set(
  (bossTargets as { targets: { id: string }[] }).targets.map((t) => t.id),
);
const isDummy = (name: string) => name.startsWith("Wooden Dummy");

export function buildCatalog(core: CoreCatalog): Catalog {
  const ids = new Set<number>(Object.values(SKILL));
  return {
    core,
    targets: core.targets.map((t) => ({
      id: t.id,
      name: t.name,
      level: t.level,
      element: t.element,
      race: t.race,
      size: t.size as TargetSize,
      finalPdmgRed: t.finalPdmgRed,
      boss: BOSS_IDS.has(t.id),
      verified:
        t.id === "Phreeoni:160" || t.id === "Wooden Dummy (L):50"
          ? "exact"
          : "unverified",
    })),
    skills: core.skills
      .filter((s) => ids.has(s.id))
      .map((s) => ({ id: s.id, name: s.name.en, maxLevel: s.maxLevel })),
    // Every node is accepted; simulate() reports what each one does.
    shadows: (core.mechanics?.shadowNodes ?? []).map((s) => ({
      id: s.id,
      name: s.name.en,
      maxLevel: Object.keys(s.factorsByLevel).length || s.maxLevel,
    })),
    buffs: BUFF_LIST,
  };
}

export async function loadCatalog(): Promise<Catalog> {
  return buildCatalog(await loadCoreCatalog());
}

// ---------------------------------------------------------------- stats

function factor(catalog: Catalog, id: number, level: number, order: number) {
  return catalog.core.skills
    .find((s) => s.id === id)
    ?.factorsByLevel[String(level)]?.find((f) => f.FactorOrder === order)?.FinalFactor;
}
function shadowFactor(catalog: Catalog, id: number, level: number, order: number) {
  return catalog.core.mechanics?.shadowNodes
    .find((s) => s.id === id)
    ?.factorsByLevel[String(level)]?.find((f) => f.order === order)?.value ?? undefined;
}
function shadowNode(build: BuildInput, id: number) {
  return build.shadow.find((s) => s.id === id && s.level > 0);
}

/** Panel with True Sight either up or down. */
/** `inCombat` adds the full-stack Vesper / Mystic effects (simulate only; the panel view stays as captured). */
function resolvePanel(build: BuildInput, catalog: Catalog, trueSight: boolean, inCombat = false): ResolvedStats {
  const panel: StatPanel = {};
  const sources: ResolvedStats["sources"] = [];
  const unsupported: string[] = [];
  const inc = build.panelIncludes ?? {};
  for (const [k, v] of Object.entries(build.baseStats ?? {}))
    if (v !== undefined && Number.isFinite(v)) {
      panel[k] = v;
      sources.push({ stat: k, from: "panel", value: v });
    }
  if (!build.baseStats)
    unsupported.push("ไม่มี baseStats: ยังแปลงอุปกรณ์เป็นสแตทไม่ได้ ใส่ค่าจากหน้า Details");
  const warg = build.skills[String(SKILL.wargRider)] ?? 0;
  // Warg Rider (follow): P.ATK +5%/level, measured +50% at Lv10 (H1).
  const wargPct = warg > 0 ? (factor(catalog, SKILL.wargRider, warg, 4) ?? 5 * warg) : 0;
  // Increase P.ATK % buffs add to one bucket (H1: Warg +50% + True Sight +50% = +100%).
  let bucket =
    build.patkBucket ??
    1 + (inc.wargRider ? wargPct / 100 : 0) + (inc.trueSight ? TRUE_SIGHT_PATK_PCT / 100 : 0);
  let patk = panel["P.ATK"] ?? 0;
  const addPatk = (pct: number, from: string) => {
    const next = bucket + pct / 100;
    const before = patk;
    patk = (patk * next) / bucket;
    bucket = next;
    sources.push({ stat: "P.ATK", from, value: patk - before });
  };
  // True Sight Crit branch when 2 x Final P.PEN < Crit DMG Bonus (skill text).
  const critBranch = () => 2 * (panel["Final P.PEN"] ?? 0) < (panel["Crit DMG Bonus"] ?? 0);
  if (inc.trueSight) {
    addPatk(-TRUE_SIGHT_PATK_PCT, "True Sight (เอาออกจากพาเนล)");
    if (critBranch()) panel["Crit DMG Bonus"] = (panel["Crit DMG Bonus"] ?? 0) - TRUE_SIGHT_CRIT_PCT;
  }
  if (warg > 0 && !inc.wargRider) addPatk(wargPct, `Warg Rider Lv.${warg}`);
  if (warg > 0 && inc.wargRider)
    sources.push({ stat: "P.ATK", from: `Warg Rider Lv.${warg} (รวมในพาเนลแล้ว)`, value: 0 });
  if (trueSight) {
    const crit = critBranch();
    addPatk(TRUE_SIGHT_PATK_PCT, "True Sight");
    if (crit) {
      panel["Crit DMG Bonus"] = (panel["Crit DMG Bonus"] ?? 0) + TRUE_SIGHT_CRIT_PCT;
      sources.push({ stat: "Crit DMG Bonus", from: "True Sight", value: TRUE_SIGHT_CRIT_PCT });
    } else {
      panel["Final P.PEN"] = (panel["Final P.PEN"] ?? 0) + 50;
      sources.push({ stat: "Final P.PEN", from: "True Sight", value: 50 });
    }
    const tsI = shadowNode(build, SHADOW.trueSightI);
    const bonus = tsI ? (shadowFactor(catalog, tsI.id, tsI.level, 2) ?? 0) : 0;
    if (bonus) {
      panel["Final P.DMG Bonus"] = (panel["Final P.DMG Bonus"] ?? 0) + bonus;
      sources.push({ stat: "Final P.DMG Bonus", from: `Shadow True Sight I Lv.${tsI!.level}`, value: bonus });
    }
  }
  const combat = inCombat ? (build.combat ?? {}) : {};
  if (combat.vesper) {
    const v = vesperPerStack(combat.vesperLevel ?? 3);
    addPatk(v.patk * VESPER_STACKS, `Vesper ${VESPER_STACKS} ชั้น (ระหว่างสู้)`);
    panel["Final Damage Bonus"] = (panel["Final Damage Bonus"] ?? 0) + v.fdmg * VESPER_STACKS;
    sources.push({ stat: "Final Damage Bonus", from: `Vesper ${VESPER_STACKS} ชั้น (ระหว่างสู้)`, value: v.fdmg * VESPER_STACKS });
  }
  if (combat.eternalChaos) {
    const add = eternalChaosPoints(combat.eternalChaosStat, combat.eternalChaosTotal);
    panel["Final P.DMG Bonus"] = (panel["Final P.DMG Bonus"] ?? 0) + add;
    sources.push({ stat: "Final P.DMG Bonus", from: "Eternal Chaos MAX (ระหว่างสู้)", value: add });
  }
  if (combat.eternalChaosShadow) {
    const add = eternalChaosShadowPoints(combat.eternalChaosShadowLevel, combat.eternalChaosTotal);
    panel["Final P.DMG Bonus"] = (panel["Final P.DMG Bonus"] ?? 0) + add;
    sources.push({ stat: "Final P.DMG Bonus", from: "Eternal Chaos Shadow (ระหว่างสู้)", value: add });
  }
  if (combat.mystic) {
    const add = mysticPerStack(combat.mysticLevel ?? 2) * MYSTIC_STACKS;
    panel["Neutral Enhance"] = (panel["Neutral Enhance"] ?? 0) + add;
    sources.push({ stat: "Neutral Enhance", from: `Mystic Longbow ${MYSTIC_STACKS} ชั้น (ระหว่างสู้)`, value: add });
  }
  panel["P.ATK"] = patk;
  const beetleCard = build.gear.some((g) => g.cards?.includes(BEETLE_KING_CARD));
  if ((build.buffs.includes(BUFF.beetleKing) || beetleCard) && !inc.beetleKing) {
    panel["P.DMG Bonus"] = (panel["P.DMG Bonus"] ?? 0) + BEETLE_KING_PDMG;
    sources.push({ stat: "P.DMG Bonus", from: "Beetle King Card", value: BEETLE_KING_PDMG });
  }
  for (const g of build.gear) {
    const name = catalog.core.equipment.find((e) => e.id === g.itemId)?.name.en ?? `item ${g.itemId}`;
    unsupported.push(`${name}: สแตทของอุปกรณ์/การ์ด/Enchant ยังไม่แปลง (ใช้ค่าพาเนล)`);
  }
  for (const b of build.buffs)
    if (!BUFF_LIST.some((x) => x.id === b)) unsupported.push(`บัฟ ${b}: ยังไม่ได้ทำโมเดล`);
  if (build.pet) unsupported.push("ดาเมจ pet ยังไม่ได้ทำโมเดล");
  return { panel, sources, unsupported, patkBucket: bucket };
}

/** Panel with every selected buff up (True Sight included when selected). */
export function resolveStats(build: BuildInput, catalog: Catalog): ResolvedStats {
  return resolvePanel(build, catalog, build.buffs.includes(BUFF.trueSight));
}

// ---------------------------------------------------------------- simulate

interface Ctx {
  panel: HitPanel;
  target: HitTarget;
  option: TargetOption;
}
/** Outer modifiers: `dmgMult` multiplies the Final Damage group (Damage
 * Increase buckets, Arrow Array); `ignoreRed` subtracts from target Final P.DMG RED. */
export interface HitMods {
  dmgMult?: number;
  ignoreRed?: number;
  /** Added to the Final Damage bucket before dmgMult (Flash). */
  finalDmgAdd?: number;
}

export function hitContext(
  stats: ResolvedStats,
  option: TargetOption,
  catalog: Catalog,
  mods: HitMods = {},
): Ctx {
  const p = stats.panel;
  const pct = (k: string) => (p[k] ?? 0) / 100;
  const finalDmg = pct("Final Damage Bonus") + (mods.finalDmgAdd ?? 0);
  return {
    option,
    panel: {
      patk: p["P.ATK"] ?? 0,
      matk: p["M.ATK"] ?? 0,
      // P.DMG Bonus Percentage multiplies the flat P.DMG (owner rule; L3–L9 fits use 5416 × 1.84).
      pdmg: (p["P.DMG Bonus"] ?? 0) * (1 + pct("P.DMG Bonus Percentage")),
      critDmg: pct("Crit DMG Bonus"),
      finalPdmg: pct("Final P.DMG Bonus"),
      enhance: pct("Neutral Enhance"),
      dex: p["DEX"] ?? 0,
      int: p["INT"] ?? 0,
      finalDmg: mods.dmgMult === undefined ? finalDmg : (1 + finalDmg) * mods.dmgMult - 1,
      attr: pct(`Element: ${option.element}`),
      race: pct(`Race: ${option.race}`),
      size: pct(`Bonus DMG to ${option.size}`),
    },
    target: {
      size: option.size,
      finalPdmgRed: Math.max(0, option.finalPdmgRed - (mods.ignoreRed ?? 0)),
      counter: elementCounter(catalog.core, "Neutral", option.element, option.boss),
    },
  };
}

/** Skill levels for the hit table; levels missing from the build use Lv.10 data. */
export function hitLevels(build: BuildInput, catalog: Catalog): HitLevels {
  const lv = (id: number) => build.skills[String(id)] ?? 0;
  const pair = (id: number, level: number) => ({
    coef: factor(catalog, id, Math.max(1, level), 1) ?? 0,
    flat: factor(catalog, id, Math.max(1, level), 2) ?? 0,
  });
  const shadowLevel = (ids: number[]) => {
    const s = build.shadow.find((x) => ids.includes(x.id) && x.level > 0);
    return s ? (shadowFactor(catalog, s.id, s.level, 2) ?? s.level) : 1;
  };
  const fsShadow = pair(SKILL.focusedShot, shadowLevel([SHADOW.focusedShotI, SHADOW.focusedShotII]));
  return {
    // Owl's Eye: 100% + 20%/level (B1/B1b); the factor table is wrong below Lv.10.
    owl: 100 + 20 * Math.max(1, lv(SKILL.owlsEye) || 10),
    precision: factor(catalog, SKILL.precision, Math.max(1, lv(SKILL.precision) || 10), 2) ?? 240,
    ds: pair(SKILL.doubleStrafe, lv(SKILL.doubleStrafe) || 10),
    fs: pair(SKILL.focusedShot, lv(SKILL.focusedShot) || 10),
    dsShadow: pair(SKILL.doubleStrafe, shadowLevel([SHADOW.doubleStrafeI, SHADOW.doubleStrafeII])),
    // FS1: shadow FS II Lv5 measured 375%+800 (table says 400%).
    fsShadow: { coef: fsShadow.coef - 25, flat: fsShadow.flat },
    prowling: factor(catalog, SKILL.prowlingWolf, Math.max(1, lv(SKILL.prowlingWolf) || 10), 1) ?? 750,
  };
}

/** Normal attacks per second: input (capped at 6) or the bare-preset 3.38. */
export function attackRateOf(build: BuildInput): AttackRateInfo {
  const given = build.attackRate;
  if (given === undefined || !Number.isFinite(given) || given <= 0)
    return { requested: DEFAULT_ATTACK_RATE, effective: DEFAULT_ATTACK_RATE, capped: false, source: "default" };
  return {
    requested: given,
    effective: Math.min(ATTACK_RATE_CAP, given),
    capped: given >= ATTACK_RATE_CAP,
    source: "input",
  };
}

/** Effects of the selected shadow nodes, with a status row per node. */
function shadowEffects(build: BuildInput, catalog: Catalog) {
  const f = (s: ShadowPick, order: number) => shadowFactor(catalog, s.id, s.level, order) ?? 0;
  const fx = {
    falconryChance: 0,
    falconryPdmgCoef: 0,
    wildAwakeningPct: 0,
    trueSightSeconds: 0,
    aceDmgPct: 0,
    aceStacks: 0,
    prowlingChance: 0,
    natureChancePct: 0,
    natureIntervalCut: 0,
    improveAspdPct: 0,
  };
  const statuses: ShadowStatus[] = [];
  for (const s of build.shadow.filter((x) => x.level > 0)) {
    const node = catalog.core.mechanics?.shadowNodes.find((n) => n.id === s.id);
    const row = (status: ShadowStatus["status"], verified: Verified, effect: string) =>
      statuses.push({ id: s.id, name: node?.name.en ?? `node ${s.id}`, level: s.level, status, verified, effect });
    if (!node) {
      row("unsupported", "unverified", "ไม่พบโหนดนี้ในข้อมูล");
      continue;
    }
    if (!Object.keys(node.factorsByLevel).length) {
      row("in-panel", "exact", "สแตทถาวร: อยู่ในพาเนลแล้ว ไม่บวกซ้ำ");
      continue;
    }
    switch (s.id) {
      case SHADOW.doubleStrafeI:
      case SHADOW.doubleStrafeII:
        row("modelled", s.id === SHADOW.doubleStrafeII && s.level === 7 ? "exact" : "approx", `Double Strafe ${f(s, 1)}%/นัด Lv.${f(s, 2)}`);
        break;
      case SHADOW.focusedShotI:
      case SHADOW.focusedShotII:
        row("modelled", s.id === SHADOW.focusedShotII && s.level === 5 ? "exact" : "approx", `Focused Shot ${f(s, 1)}%/นัด Lv.${f(s, 2)}`);
        break;
      case SHADOW.falconryMasteryI:
      case SHADOW.falconryMasteryII:
        fx.falconryChance += f(s, 1) / 100;
        fx.falconryPdmgCoef += f(s, 2);
        row("modelled", "approx", `Falconry +${f(s, 1)}%/นัด, P.DMG นก +(INT+DEX)×${f(s, 2)}`);
        break;
      case SHADOW.wildAwakeningI:
      case SHADOW.wildAwakeningII:
        fx.wildAwakeningPct += f(s, 1);
        row("modelled", "approx", `ดาเมจ Falconry +${f(s, 1)}%` + (s.id === SHADOW.wildAwakeningII ? `; True DMG ${f(s, 2)}% Max HP ไม่คิด (ไม่มีผลกับ Boss/MVP/Mini)` : ""));
        break;
      case SHADOW.trueSightI:
        fx.trueSightSeconds += f(s, 1);
        row("modelled", "approx", `True Sight +${f(s, 1)} วิ, Final P.DMG +${f(s, 2)}% ระหว่าง True Sight`);
        break;
      case SHADOW.trueSightII:
        fx.trueSightSeconds += f(s, 1);
        row("modelled", "approx", `True Sight +${f(s, 1)} วิ (โบนัส PvP ไม่คิด)`);
        break;
      case SHADOW.aceTamer:
        fx.aceDmgPct += f(s, 1);
        fx.aceStacks += f(s, 2);
        row("modelled", "approx", `ดาเมจสัตว์ ×${(1 + f(s, 1) / 100).toFixed(3)}, Boomerang +${f(s, 2)} ฮิต (โบนัส Ace ของชั้นที่เพิ่มไม่คิด)`);
        break;
      case SHADOW.prowlingWolf:
        fx.prowlingChance += f(s, 1) / 100;
        row("modelled", "approx", `Prowling Wolf +${f(s, 1)} จุด%/นัด`);
        break;
      case SHADOW.natureFriendlyI:
        fx.natureChancePct += f(s, 2);
        fx.natureIntervalCut += f(s, 1);
        row("modelled", "approx", `Nature โอกาส +${f(s, 2)} จุด% (ช่วงเว้น −${f(s, 1)} วิ ไม่คิด: อัตราที่วัดไม่ติดช่วงเว้น)`);
        break;
      case SHADOW.improveConcentrationI:
        fx.improveAspdPct += f(s, 1);
        row("modelled", "approx", `Final ASPD +${f(s, 1)}% ระหว่าง Improve Concentration: ดูหมายเหตุความเร็วยิง`);
        break;
      default:
        if (NO_PVE_DAMAGE[s.id]) row("no-pve-damage", "approx", `${NO_PVE_DAMAGE[s.id]}: ไม่มีผลกับดาเมจ PvE เป้าเดียว`);
        else row("unsupported", "unverified", "ยังไม่ได้ทำโมเดล");
    }
  }
  return { fx, statuses };
}

interface Row {
  id: string;
  label: string;
  critical: boolean;
  verified: Verified;
  formula: string;
  hits: number;
  total: number;
  capped: number;
}
type Dist = [number, number][]; // [multiplier, weight]

/** Expected per-hit value after `dist`. No per-hit cap: L1 (Large vs Phreeoni) hits
 * reached 561.6B; HIT_CAP is only the Warg Bite bleed tick (booked directly). */
function cappedHit(hit: number, dist: Dist) {
  let value = 0;
  for (const [m, w] of dist) value += w * hit * m;
  return { value, capped: 0 };
}

export function simulate(
  build: BuildInput,
  targetInput: TargetInput,
  opts: SimOptions,
  catalog: Catalog,
): SimResult {
  const option = catalog.targets.find((t) => t.id === targetInput.targetId);
  if (!option) throw Error(`ไม่พบเป้าหมาย ${targetInput.targetId}`);
  const seconds = opts.seconds > 0 ? opts.seconds : 60;
  const stats = resolvePanel(build, catalog, build.buffs.includes(BUFF.trueSight), true);
  const levels = hitLevels(build, catalog);
  const warnings = [...stats.unsupported];
  const notes: string[] = [];
  const { fx, statuses } = shadowEffects(build, catalog);
  const lv = (id: number) => build.skills[String(id)] ?? 0;
  const has = (id: number) => lv(id) > 0;
  const onBar = (id: number) => has(id) && (build.autoBar ? build.autoBar.includes(id) : true);
  const shadow = (ids: number[]) => build.shadow.find((s) => ids.includes(s.id) && s.level > 0);
  const dsShadow = shadow([SHADOW.doubleStrafeI, SHADOW.doubleStrafeII]);
  const fsShadow = shadow([SHADOW.focusedShotI, SHADOW.focusedShotII]);
  const chance = (s?: ShadowPick) =>
    s ? (shadowFactor(catalog, s.id, s.level, 1) ?? 0) / 100 : 0;
  const dsChance = chance(dsShadow),
    fsChance = chance(fsShadow);

  // ---- buffs on the timeline (DECISIONS.md: casts at 0 s and every period)
  const tsOn = build.buffs.includes(BUFF.trueSight);
  const tsSeconds = TRUE_SIGHT_SECONDS + fx.trueSightSeconds;
  const improve = build.buffs.includes(BUFF.improveConcentration);
  const improveIgnore = improve
    ? (factor(catalog, SKILL.improveConcentration, Math.max(1, lv(SKILL.improveConcentration) || 10), 1) ?? IMPROVE_IGNORE_PCT) / 100
    : 0;
  const arrayOn = build.buffs.includes(BUFF.elementalArrowArray);
  const arrayPct = arrayOn
    ? (factor(catalog, SKILL.elementalArrowArray, Math.max(1, lv(SKILL.elementalArrowArray) || 10), 1) ?? ARRAY_BONUS_PCT)
    : 0;
  const spookyOn = build.buffs.includes(BUFF.spookyLamp);
  const star = spookyStar(build.spirit?.stars ?? 4, {
    period: build.spirit?.period,
  });
  // In-combat gear effects (L3–L9). Windows from the first hit; Alien: first proc after
  // the expected wait 1/(3% × attack rate), then CD 20 s + the same wait.
  const combat = build.combat ?? {};
  const alienOn = !!combat.alien && option.boss;
  const alienWait = 1 / (ALIEN_CHANCE * attackRateOf(build).effective);
  const alienPeriod = ALIEN_COOLDOWN + alienWait;
  // Proc-based card sets: first proc after the expected wait 1/(chance × attack rate), then CD + the same wait.
  const procWindow = (on: boolean, chance: number, cooldown: number, seconds: number) => {
    const wait = 1 / (chance * attackRateOf(build).effective);
    const period = cooldown + wait;
    return {
      on,
      wait,
      period,
      seconds,
      at: (t: number) => on && t >= wait && inWindow(t - wait, period, seconds),
      /** Seconds since this window opened (only meaningful while `at` is true). */
      since: (t: number) => (t - wait) % period,
    };
  };
  const bossSet = procWindow(!!combat.bossSet && option.boss, BOSS_SET_CHANCE, BOSS_SET_COOLDOWN, BOSS_SET_SECONDS);
  const cecil = procWindow(!!combat.cecil, CECIL_CHANCE, CECIL_COOLDOWN, CECIL_SECONDS);
  const seeThrough = procWindow(!!combat.seeThrough && option.boss, SEE_THROUGH_CHANCE, SEE_THROUGH_COOLDOWN, SEE_THROUGH_SECONDS);
  // See Through stacks +1% per hit up to 10 (owner, 14 Dec: count by our hits per second, e.g. 5/s = full in 2 s).
  // While filling, the mean of 1..10 stacks is used; after that the full 10.
  const seeThroughRamp = SEE_THROUGH_STACKS / attackRateOf(build).effective;
  // Reaper's Scythe Flash: +84 when the target's element is your highest elemental enhancement, +28 otherwise
  // (tooltip). The archer's arrows are Neutral, so Neutral Enhance unless another "<Element> Enhancement" is higher.
  const enhanceOf = (el: string) => stats.panel[el === "Neutral" ? "Neutral Enhance" : `${el} Enhancement`] ?? 0;
  const ELEMENTS = ["Neutral", "Wind", "Earth", "Water", "Fire", "Holy", "Shadow", "Ghost", "Poison", "Undead"];
  const topElement = ELEMENTS.reduce((a, b) => (enhanceOf(b) > enhanceOf(a) ? b : a), "Neutral");
  const flashPct = option.element === topElement ? FLASH_FDMG_PCT : FLASH_OFF_ELEMENT_PCT;
  const state = (time: number) => ({
    bossSet: bossSet.at(time),
    cecil: cecil.at(time),
    seeThrough: seeThrough.at(time),
    seeThroughFull: seeThrough.at(time) && seeThrough.since(time) >= seeThroughRamp,
    ts: tsOn && inWindow(time, TRUE_SIGHT_PERIOD, tsSeconds),
    spooky: spookyOn && inWindow(time, star.period, star.seconds),
    array: arrayOn && inWindow(time, ARRAY_PERIOD, ARRAY_SECONDS),
    tender: !!combat.tender && inWindow(time, TENDER_PERIOD, TENDER_SECONDS),
    flash: !!combat.flash && inWindow(time, FLASH_PERIOD, FLASH_SECONDS),
    spear: !!combat.spear && inWindow(time, SPEAR_PERIOD, SPEAR_SECONDS),
    nian: !!combat.nian && inWindow(time, NIAN_PERIOD, NIAN_SECONDS),
    alien: alienOn && time >= alienWait && inWindow(time - alienWait, alienPeriod, ALIEN_SECONDS),
  });
  type State = ReturnType<typeof state>;

  // ---- per-state hit tables (one per Focused mark count 0..5)
  const extraBirdPdmg = (p: HitPanel) => fx.falconryPdmgCoef * (p.int + p.dex);
  interface Tables {
    marks: HitTable[];
    bird: number;
    /** Elegy tick per Focused mark count 0..5. */
    elegy: number[];
  }
  const cache = new Map<number, Tables>();
  const tablesFor = (s: State): Tables => {
    const key =
      +s.ts | (+s.spooky << 1) | (+s.array << 2) | (+s.tender << 3) | (+s.flash << 4) | (+s.nian << 5) | (+s.alien << 6) | (+s.spear << 7) |
      (+s.bossSet << 8) | (+s.cecil << 9) | (+s.seeThrough << 10) | (+s.seeThroughFull << 11);
    const hit = cache.get(key);
    if (hit) return hit;
    const st = s.ts === tsOn ? stats : resolvePanel(build, catalog, s.ts, true);
    // Additive Damage Increase pool: TS +20, Spooky +40 and Arrow Array +20 (L10, 8 Nov: x8/7 and x1.1 steps,
    // so Array joins the pool instead of a separate x1.20).
    const dmgInc =
      (s.ts ? TRUE_SIGHT_DMG_PCT : 0) + (s.spooky ? star.buffPct : 0) + (s.array ? arrayPct : 0);
    // Spear is its own multiplier (L10 x1.84000 on every state, Elegy included), never the Final DMG pool.
    const dmgMult =
      (1 + dmgInc / 100) * (s.alien ? ALIEN_MULT : 1) * (s.spear ? SPEAR_MULT : 1) *
      (s.bossSet ? BOSS_SET_MULT : 1) *
      (s.seeThrough ? 1 + (SEE_THROUGH_MULT - 1) * (s.seeThroughFull ? 1 : (SEE_THROUGH_STACKS + 1) / 2 / SEE_THROUGH_STACKS) : 1);
    const ignoreRed = improveIgnore + (s.seeThrough ? SEE_THROUGH_IGNORE : 0);
    const mods: HitMods = dmgMult !== 1 || ignoreRed ? { dmgMult, ignoreRed } : {};
    // Elegy context: no Tender / Flash / Nian (L4/L9: Elegy ticks unchanged by them).
    const ctxElegy = hitContext(st, option, catalog, mods);
    const bucket = st.patkBucket ?? 1;
    const base = hitContext(st, option, catalog, { ...mods, finalDmgAdd: s.flash ? flashPct / 100 : 0 });
    const ctx = {
      ...base,
      panel: {
        ...base.panel,
        critDmg: base.panel.critDmg + (s.tender ? TENDER_CRIT_PCT / 100 : 0),
        enhance: base.panel.enhance + (s.bossSet ? (combat.bossSetEnhance ?? 0) / 100 : 0),
        patk: s.nian ? (base.panel.patk * (bucket + NIAN_PATK_PCT / 100)) / bucket : base.panel.patk,
      },
    };
    // One additive pool 1 + 0.08·marks + 0.20·[TS] + 0.40·[Spooky] (TS1-bar-asis, SP1/SP2).
    // dmgMult already holds the TS/Spooky part, so marks divide it out.
    const markShared = dmgInc / 100;
    const marks = Array.from({ length: MARK_MAX + 1 }, (_, k) =>
      hitTable(ctx.panel, ctx.target, levels, markMultiplier(k, markShared)),
    );
    // Ranger Cecil Hunting Pulse: "does not apply to critical hits" (client EN text), so only the
    // non-crit active casts (Double Strafe / Focused Shot) get ×1.30; normals, falcon, wolf and Elegy crit.
    if (s.cecil) {
      const pc = { ...ctx.panel, finalDmg: (1 + ctx.panel.finalDmg) * CECIL_MULT - 1 };
      marks.forEach((m, k) => {
        const c = hitTable(pc, ctx.target, levels, markMultiplier(k, markShared));
        m.dsActive = c.dsActive;
        m.fsActive = c.fsActive;
      });
    }
    const p = ctx.panel;
    const bird = fx.falconryPdmgCoef
      ? critHit(2 * falconBase(p.dex, p.int), { ...p, pdmg: p.pdmg + extraBirdPdmg(p) }, mBeast(p, ctx.target))
      : marks[0].bird;
    // Elegy tick: floor(CritDMG × 40 × Adaptive ATK) × M_normal × pool, no P.DMG, always crit.
    // Adaptive ATK ≈ P.ATK + 4 × M.ATK: fits L5/L9 to 6e-5 (×1.0230 over P.ATK alone on Large, and
    // True Sight's P.ATK raising Elegy a little less than normals); the bare dummy has no M.ATK in the panel.
    const pe = ctxElegy.panel;
    const elegyRaw = Math.floor((pe.patk + ELEGY_MATK_WEIGHT * (pe.matk ?? 0)) * star.elegyCoef * star.elegyScale);
    const elegy = Array.from({ length: MARK_MAX + 1 }, (_, k) =>
      critHit(elegyRaw, pe, mNormal(pe, ctx.target) * markMultiplier(k, markShared), 0),
    );
    const t = { marks, bird, elegy };
    cache.set(key, t);
    return t;
  };

  // ---- multiplier distributions applied after the table, capped per hit
  const aceNode = 1 + fx.aceDmgPct / 100;
  // Ace model (owner, L8b): no shadow node = 3-tier mix; shadow = 5 × 7.2%; + Time Holder = 6 × 7.6%.
  const aceModel: AceModel = combat.ace ?? (shadow([SHADOW.aceTamer]) ? "shadow" : "none");
  const aceStack = aceModel === "none" ? null : ACE_MODELS[aceModel];
  const aceDist: Dist = has(SKILL.aceTamer)
    ? opts.stacks === "zero"
      ? [[aceNode, 1]]
      : aceStack
        ? [[(1 + (aceStack.stacks * aceStack.pct) / 100) * aceNode, 1]]
        : opts.stacks === "full"
          ? [[Math.max(...ACE_TIERS.map(([m]) => m)) * aceNode, 1]]
          : ACE_TIERS.map(([m, w]) => [m * aceNode, w])
    : [[1, 1]];
  const hawkDist: Dist = has(SKILL.hawkMastery)
    ? [
        [HAWK_ACTIVE, HAWK_ACTIVE_SHARE],
        [1, 1 - HAWK_ACTIVE_SHARE],
      ]
    : [[1, 1]];
  const times = (a: Dist, b: Dist): Dist => a.flatMap(([m, w]) => b.map(([n, v]) => [m * n, w * v] as [number, number]));
  const hawkAce = times(hawkDist, aceDist);
  const one: Dist = [[1, 1]];

  const rows = new Map<string, Row>();
  const add = (
    id: string,
    label: string,
    hit: number,
    count: number,
    meta: Omit<Row, "id" | "label" | "hits" | "total" | "capped">,
    dist: Dist = one,
  ) => {
    if (count <= 0) return;
    const c = cappedHit(hit, dist);
    const r = rows.get(id) ?? { id, label, hits: 0, total: 0, capped: 0, ...meta };
    r.hits += count;
    r.total += c.value * count;
    r.capped += c.capped * count;
    rows.set(id, r);
  };

  // ---- event timeline: attacks plus active casts, all deterministic
  const rate = attackRateOf(build);
  const precision = onBar(SKILL.precision);
  const inPrecision = (time: number) => precision && time % 40 < 10;
  type Ev = { time: number; kind: "attack" | "ds" | "fs" | "fa" | "boomerang" | "elegy" };
  const evs: Ev[] = [];
  // 1e-9: k / rate summed in floating point must not add an attack at t = seconds.
  for (let time = 0; time < seconds - 1e-9; ) {
    evs.push({ time, kind: "attack" });
    time += 1 / (inPrecision(time) ? rate.effective * PRECISION_RATE : rate.effective);
  }
  const every = (kind: Ev["kind"], gap: number) => {
    for (let time = 0; time < seconds; time += gap) evs.push({ time, kind });
  };
  if (onBar(SKILL.doubleStrafe)) every("ds", DS_CADENCE);
  if (onBar(SKILL.focusedShot)) every("fs", FS_CADENCE);
  if (onBar(SKILL.falconAssault)) every("fa", FA_COOLDOWN);
  const boomerangStacks = has(SKILL.aceTamer) ? (aceStack ? aceStack.stacks : 3 + fx.aceStacks) : 0;
  if (onBar(SKILL.boomerang) && boomerangStacks) every("boomerang", 7);
  // Elegy zone at every Spooky cast, one tick per second.
  if (spookyOn)
    for (let cast = 0; cast < seconds; cast += star.period)
      for (let k = 0; k < star.elegyTicks && cast + k < seconds; k++) evs.push({ time: cast + k, kind: "elegy" });
  evs.sort((a, b) => a.time - b.time);

  let marks = 0,
    markEnd = -1,
    fsAcc = 0,
    nextOwl = 0;
  const markIndex = (time: number) =>
    opts.stacks === "zero"
      ? 0
      : opts.stacks === "full"
        ? has(SKILL.focusedShot) || fsShadow
          ? MARK_MAX
          : 0
        : time < markEnd
          ? marks
          : 0;
  const addMark = (time: number) => {
    marks = time < markEnd ? Math.min(MARK_MAX, marks + 1) : 1;
    markEnd = time + MARK_SECONDS;
  };
  const crit = { critical: true };
  const markNote = " × Focused mark (+8%/ชั้น สูงสุด 5)";
  const faceworm = combat.faceworm ? facewormPct(combat.weaponRefine ?? 11) : 0;
  const prowling = PROWLING_CHANCE + fx.prowlingChance;
  const birdRate = FALCONRY_PER_NORMAL + fx.falconryChance;
  const wildAwakening = 1 + fx.wildAwakeningPct / 100;
  // Nature Friendly: measured procs/s at 3.38 attacks/s, booked per attack.
  const natureLevel = lv(SKILL.natureFriendly);
  const natureBase = factor(catalog, SKILL.natureFriendly, Math.max(1, natureLevel || 10), 1) ?? 30;
  const natureKids = [has(SKILL.blitz) && "blitz", has(SKILL.falconAssault) && "fa"].filter(Boolean) as ("blitz" | "fa")[];
  const naturePerAttack = has(SKILL.natureFriendly) && natureKids.length
    ? ((has(SKILL.aceTamer) ? NATURE_RATE_ACE : NATURE_RATE) / DEFAULT_ATTACK_RATE) *
      ((natureBase + fx.natureChancePct) / natureBase)
    : 0;

  for (const ev of evs) {
    const tb = tablesFor(state(ev.time));
    const m = tb.marks[markIndex(ev.time)];
    const t = tb.marks[0];
    if (ev.kind === "ds") {
      add("skill:double-strafe", `Double Strafe Lv.${lv(SKILL.doubleStrafe)}`, m.dsActive, 1, {
        critical: false,
        verified: "exact",
        formula: `M_normal × (1.116 × (${levels.ds.coef}% × P.ATK + ${levels.ds.flat}) + 2 × P.DMG)${markNote}; ทุก ~${DS_CADENCE} วิ`,
      });
      continue;
    }
    if (ev.kind === "fs") {
      add("skill:focused-shot", `Focused Shot Lv.${lv(SKILL.focusedShot)}`, m.fsActive, 1, {
        critical: false,
        verified: "exact",
        formula: `M_normal × (1.116 × (${levels.fs.coef}% × P.ATK + ${levels.fs.flat}) + P.DMG)${markNote}; ทุก ${FS_CADENCE} วิ`,
      });
      addMark(ev.time);
      continue;
    }
    if (ev.kind === "fa") {
      add("bird:assault-active", "Falcon Assault (กดเอง) · ต่อฮิต", t.faHit, 3, {
        ...crit,
        verified: "approx",
        formula: "M_beast × (CritDMG × 8B + P.DMG) × Hawk Mastery 1.30 (~85% ของครั้ง) × Ace; 3 ฮิต/ครั้ง ทุก ~40 วิ; เพดานคิดต่อฮิต",
      }, hawkAce);
      continue;
    }
    if (ev.kind === "boomerang") {
      add("bird:boomerang", "Hawk Boomerang (ต่อฮิต)", t.boomerangHit, boomerangStacks, {
        ...crit,
        verified: "approx",
        formula: `${boomerangStacks} ฮิต (= Ace stack สูงสุด) × (FA 1 ฮิต × 1.30) × Ace; ความถี่ยังไม่ได้วัด (สมมติทุก 7 วิ)`,
      }, aceDist);
      continue;
    }
    if (ev.kind === "elegy") {
      add("spirit:elegy", `Spooky Lamp ★${star.stars} · Elegy (ต่อติ๊ก, ประมาณ)`, tb.elegy[markIndex(ev.time)], 1, {
        ...crit,
        verified: "approx",
        formula: `ประมาณ: M_normal × CritDMG × ${star.elegyScale} × ${star.elegyCoef} × P.ATK${markNote} + True Sight/Spooky ในวงเดียวกัน; ไม่มี P.DMG; ${star.elegyTicks} ติ๊ก/ครั้ง ทุก ${star.period} วิ; ×${star.elegyScale} ปรับจาก SP1/SP2`,
      });
      continue;
    }
    // attack event
    const prec = inPrecision(ev.time);
    if (prec)
      add("precision", `Precision Shot Lv.${lv(SKILL.precision)} (ต่อดอก)`, m.precision, 3, {
        ...crit,
        verified: "exact",
        formula: `M_normal × (CritDMG × ${levels.precision}% × P.ATK + P.DMG)${markNote}; 3 ดอก/ครั้ง, 10 วิ ทุก 40 วิ, ความเร็วยิง ×${PRECISION_RATE}`,
      });
    else
      add("normal", "โจมตีธรรมดา · คริ", m.normal, 1, {
        ...crit,
        verified: "exact",
        formula: `M_normal × (CritDMG × P.ATK + P.DMG)${markNote}; ${rate.effective} นัด/วิ`,
      });
    // Faceworm Queen set (L8a: 0.2320 × the normal hit without marks; copies Precision per arrow).
    if (faceworm)
      add("set:faceworm", `Faceworm Queen set (${faceworm}% ของโจมตีธรรมดา/Precision)`,
        Math.floor((prec ? t.precision : t.normal) * faceworm / 100), prec ? 3 : 1, {
          ...crit,
          verified: "approx",
          formula: `(10% + 2.2% × (ตีบวกอาวุธ − 5)) × ดาเมจโจมตีธรรมดา/Precision ต่อดอก ที่ไม่มี Focused mark; ได้ TS/Tender/Flash/Spooky/Nian`,
        });
    if (has(SKILL.owlsEye) && ev.time + 1e-9 >= nextOwl) {
      add("owl", `Owl's Eye Lv.${lv(SKILL.owlsEye)}`, m.owl, 1, {
        ...crit,
        verified: "exact",
        formula: `M_normal × (CritDMG × ${levels.owl}% × P.ATK + P.DMG)${markNote}; 1 ครั้ง/8 วิ`,
      });
      nextOwl = ev.time + OWL_INTERVAL;
    }
    if (dsShadow)
      add(`shadow:${dsShadow.id}`, `Shadow · Double Strafe (${Math.round(dsChance * 100)}%)`, m.dsShadow, dsChance, {
        ...crit,
        verified: "exact",
        formula: `M_normal × (CritDMG × (${levels.dsShadow.coef}% × P.ATK + ${levels.dsShadow.flat}) + 2 × P.DMG)${markNote}`,
      });
    if (fsShadow) {
      add(`shadow:${fsShadow.id}`, `Shadow · Focused Shot (${Math.round(fsChance * 100)}%)`, m.fsShadow, fsChance, {
        ...crit,
        verified: fsShadow.id === SHADOW.focusedShotII && fsShadow.level === 5 ? "exact" : "approx",
        formula: `M_normal × (CritDMG × (${levels.fsShadow.coef}% × P.ATK + ${levels.fsShadow.flat}) + P.DMG)${markNote}`,
      });
      fsAcc += fsChance;
      while (fsAcc >= 1) {
        fsAcc -= 1;
        addMark(ev.time);
      }
    }
    if (has(SKILL.falconry))
      add("bird:falconry", "Falconry Mastery (นก)", tb.bird * wildAwakening, birdRate, {
        ...crit,
        verified: "approx",
        formula:
          `M_beast × (CritDMG × 2B + P.DMG${fx.falconryPdmgCoef ? ` + (INT+DEX)×${fx.falconryPdmgCoef}` : ""})` +
          `${fx.wildAwakeningPct ? ` × Wild Awakening ${wildAwakening.toFixed(2)}` : ""} × Ace; B = 80 + 2·max(DEX,INT) + floor(DEX/8)^1.8 + 2·INT; ~${birdRate.toFixed(3)}/นัด`,
      }, aceDist);
    if (has(SKILL.wargRider) && has(SKILL.prowlingWolf)) {
      add("wolf", "Prowling Wolf · คริ", t.wolfA, prowling, {
        ...crit,
        verified: "approx",
        formula: `M_beast × (CritDMG × ${levels.prowling}% × P.ATK + P.DMG) × Ace; โอกาส ${(prowling * 100).toFixed(2)}%/นัด`,
      }, aceDist);
      const bite = has(SKILL.wolfFang)
        ? ((factor(catalog, SKILL.wolfFang, lv(SKILL.wolfFang), 2) ?? 0) / 100) * (1 - prowling)
        : 0;
      add("wolf:bite", "Warg Bite · คริ", t.wolfB, bite, {
        ...crit,
        verified: "approx",
        formula: "Prowling Wolf × 1.0196 × Ace; Wolf Fang 12% เมื่อไม่ติด Prowling Wolf",
      }, aceDist);
      if (!option.boss && isDummy(option.name))
        add("wolf:bleed", "Warg Bite Bleed (ต่อวินาที)", HIT_CAP, bite * BLEED_CHANCE * BLEED_TICKS, {
          critical: false,
          verified: "approx",
          formula: `${BLEED_PCT * 100}% Max HP/วิ × ${BLEED_TICKS} วิ, โอกาส 50%; หุ่นฝึก HP สูงจนชนเพดาน ${HIT_CAP.toLocaleString()} ต่อครั้ง; ไม่ใช้กับ Boss/MVP/Mini`,
        });
    }
    // Nature Friendly: Blitz/FA procs; Ace applies, Hawk active does not.
    for (const kid of naturePerAttack ? natureKids : [])
      add(
        kid === "blitz" ? "bird:blitz" : "bird:assault",
        kid === "blitz" ? "Nature · Blitz Beat · ต่อฮิต" : "Nature · Falcon Assault · ต่อฮิต",
        kid === "blitz" ? t.blitzHit : t.faHit,
        (3 * naturePerAttack) / natureKids.length,
        {
          ...crit,
          verified: "approx",
          formula: `M_beast × (CritDMG × ${kid === "blitz" ? 4 : 8}B + P.DMG) × Ace; 3 ฮิต/proc; Nature ~${has(SKILL.aceTamer) ? NATURE_RATE_ACE : NATURE_RATE}/วิ ที่ 3.38 นัด/วิ แบ่งเท่ากัน ปรับตามความเร็วยิง; ไม่รับ Hawk Mastery 1.30`,
        },
        aceDist,
      );
  }
  if (has(SKILL.natureFriendly) && !natureKids.length)
    warnings.push("Nature Friendly ต้องมี Blitz Beat หรือ Falcon Assault");
  if (has(SKILL.wargRider) && has(SKILL.wolfFang) && !option.boss && !isDummy(option.name))
    warnings.push("Bleed ของ Warg Bite ยังไม่คิดกับมอนธรรมดา (ไม่รู้ Max HP)");

  // ---- attack-rate notes
  if (rate.source === "default") {
    if (!build.baseStats?.["ASPD"] || build.baseStats["ASPD"] !== 1691)
      warnings.push(`ความเร็วยิง ${rate.effective}/วิ วัดที่ ASPD 1691 / Final ASPD 105% เท่านั้น`);
  } else {
    notes.push(`ความเร็วยิง ${rate.effective}/วิ จากค่าที่ใส่ (approx; เพดาน ${ATTACK_RATE_CAP}/วิ)`);
    if (rate.requested > ATTACK_RATE_CAP)
      notes.push(`ใส่ ${rate.requested}/วิ เกินเพดาน ${ATTACK_RATE_CAP}/วิ: ใช้ ${ATTACK_RATE_CAP}/วิ ส่วนที่เกินไม่มีผล`);
  }
  if (fx.improveAspdPct && improve)
    notes.push(
      rate.effective >= ATTACK_RATE_CAP
        ? `Improve Concentration I (Final ASPD +${fx.improveAspdPct}%): ไม่มีผล ความเร็วยิงชนเพดาน ${ATTACK_RATE_CAP}/วิ แล้ว`
        : `Improve Concentration I (Final ASPD +${fx.improveAspdPct}%): ยังไม่แปลงเป็นความเร็วยิง (ไม่มีเส้นโค้ง ASPD→นัด/วิ ที่วัดแล้ว); ใส่ attackRate ที่วัดได้`,
    );
  if (dsShadow?.id === SHADOW.doubleStrafeII && option.boss)
    warnings.push("Double Strafe II ลด Final P.DEF ของเป้า: ยังไม่ได้ทำโมเดล");
  if (option.verified !== "exact")
    warnings.push(`เป้า ${option.id}: ตัวคูณลดดาเมจยังไม่ได้ตรวจกับเกม`);
  if (build.spirit && !spookyOn)
    notes.push(`Spooky Lamp ★${star.stars}: ยังไม่ได้เลือกบัฟ; สเตทถาวรของสปิริตอยู่ในพาเนลแล้ว`);

  // ---- buff status rows
  const uptime = (period: number, dur: number) => {
    let up = 0;
    for (let start = 0; start < seconds; start += period) up += Math.min(dur, period, seconds - start);
    return up / seconds;
  };
  const buffs: BuffStatus[] = [];
  const rank: Verified[] = ["unverified", "approx", "exact"];
  const pushBuff = (id: string, label: string, up: number, parts: BuffStatus["parts"]) =>
    buffs.push({
      id,
      label,
      uptime: up,
      verified: parts.reduce<Verified>((v, x) => (rank.indexOf(x.verified) < rank.indexOf(v) ? x.verified : v), "exact"),
      effect: parts.map((x) => x.effect).join("; "),
      parts,
    });
  if (tsOn)
    pushBuff(BUFF.trueSight, "True Sight", uptime(TRUE_SIGHT_PERIOD, tsSeconds), [
      { effect: `${tsSeconds} วิ ทุก ${TRUE_SIGHT_PERIOD} วิ (เริ่ม 0 วิ)`, verified: "approx" },
      {
        effect: `P.ATK +${TRUE_SIGHT_PATK_PCT}% ถังเดียวกับ Warg Rider${build.patkBucket ? ` (ถัง ${build.patkBucket.toFixed(3)})` : ""}; ตรวจแล้ว: พาเนล 8384→12576→16768`,
        verified: "exact",
      },
      { effect: `Crit DMG +${TRUE_SIGHT_CRIT_PCT}%, ดาเมจต่อมอนสเตอร์ +${TRUE_SIGHT_DMG_PCT}%`, verified: "approx" },
    ]);
  if (improve)
    pushBuff(BUFF.improveConcentration, "Improve Concentration", 1, [
      {
        effect: `ลด Final P.DMG RED เป้า ${Math.round(improveIgnore * 100)} จุด% (แบบชีตเดิม; ยังไม่รู้ว่าเป็นสัดส่วนหรือจุด%); 60 วิ CD 20 วิ = ติดตลอด`,
        verified: "approx",
      },
    ]);
  if (arrayOn)
    pushBuff(BUFF.elementalArrowArray, "Elemental Arrow Array", uptime(ARRAY_PERIOD, ARRAY_SECONDS), [
      {
        effect: `ดาเมจ +${arrayPct}% เข้าวงบวกเดียวกับ Focused / True Sight / Spooky ${ARRAY_SECONDS} วิ ทุก ${ARRAY_PERIOD} วิ (วัด L10)`,
        verified: "approx",
      },
    ]);
  if (spookyOn)
    pushBuff(BUFF.spookyLamp, `Spooky Lamp ★${star.stars}`, uptime(star.period, star.seconds), [
      { effect: `ดาเมจต่อมอนสเตอร์ +${star.buffPct}%`, verified: star.verified.buffPct },
      { effect: `นาน ${star.seconds} วิ`, verified: star.verified.seconds },
      { effect: `คูลดาวน์ ${star.period} วิ`, verified: star.verified.period },
      { effect: "+40% อยู่วงบวกเดียวกับ Focused mark และ True Sight +20% (SP1/SP2)", verified: "exact" },
      {
        effect: `Elegy (ประมาณ): ${star.elegyTicks} ติ๊ก/ครั้ง CritDMG × ${star.elegyScale}×${star.elegyCoef} × P.ATK เข้าวงเดียวกัน`,
        verified: star.verified.elegy,
      },
      { effect: "สเตทถาวรไม่บวกซ้ำ", verified: "exact" },
    ]);
  const timed = (on: boolean | undefined, id: string, label: string, period: number, dur: number, effect: string) => {
    if (on) pushBuff(id, label, uptime(period, dur), [{ effect, verified: "approx" }]);
  };
  timed(combat.tender, "combat:tender", "Fat Tiger · Tender", TENDER_PERIOD, TENDER_SECONDS,
    `Crit DMG +${TENDER_CRIT_PCT}% ${TENDER_SECONDS} วิ ทุก ${TENDER_PERIOD} วิ (วัด L4–L7 ×1.2192); ไม่รวม Elegy`);
  timed(combat.flash, "combat:flash", "Divinity · Flash", FLASH_PERIOD, FLASH_SECONDS,
    `Final DMG +${flashPct}% ${FLASH_SECONDS} วิ ทุก ~${FLASH_PERIOD} วิ (${flashPct === FLASH_FDMG_PCT ? `เป้าธาตุ ${option.element} ตรงกับเสริมแกร่งสูงสุด · วัด ×1.5915` : `เป้าธาตุ ${option.element} ไม่ตรงกับเสริมแกร่งสูงสุด ${topElement} · +${FLASH_OFF_ELEMENT_PCT}% ผู้ใช้ตรวจในเกมแล้วเลขตรง (14 ธ.ค.)`}); ไม่รวม Elegy`);
  timed(combat.spear, "combat:spear", "Divinity · Spear of Eternity", SPEAR_PERIOD, SPEAR_SECONDS,
    `ดาเมจต่อมอนสเตอร์/MVP/Mini/Boss ×${SPEAR_MULT} (ตัวคูณแยก ไม่อยู่ใน Final DMG) ${SPEAR_SECONDS} วิ ทุก ~12–15 วิ (วัด L10); รวม Elegy`);
  timed(combat.nian, "combat:nian", "Nian Dragon [Day]", NIAN_PERIOD, NIAN_SECONDS,
    `P.ATK +${NIAN_PATK_PCT}% ในถัง P.ATK ${NIAN_SECONDS} วิ ทุก ${NIAN_PERIOD} วิ; ไม่รวม Elegy`);
  if (combat.alien)
    pushBuff("combat:alien", "Alien Adacic set", alienOn ? uptime(alienPeriod, ALIEN_SECONDS) : 0, [
      {
        effect: alienOn
          ? `×${ALIEN_MULT} ต่อ MVP/Mini/Boss ${ALIEN_SECONDS} วิ, CD ${ALIEN_COOLDOWN} วิ, ติด ${ALIEN_CHANCE * 100}%/ฮิต (รอเฉลี่ย ${alienWait.toFixed(1)} วิ); วัดที่หุ่นได้ ×${ALIEN_MULT}`
          : "เป้านี้ไม่ใช่ MVP/Mini/Boss: ไม่มีผล",
        verified: alienOn ? "approx" : "unverified",
      },
    ]);
  const procBuff = (w: typeof bossSet, asked: unknown, id: string, label: string, effect: string, bossOnly: boolean) => {
    if (!asked) return;
    pushBuff(id, label, w.on ? uptime(w.period, w.seconds) : 0, [
      {
        effect: w.on
          ? `${effect} · รอ proc เฉลี่ย ${w.wait.toFixed(1)} วิ → ติด ~${Math.round(uptime(w.period, w.seconds) * 100)}% ของเวลา (ข้อความการ์ด ยังไม่ได้วัดในเกม)`
          : bossOnly ? "เป้านี้ไม่ใช่ MVP/Mini/Boss: ไม่มีผล" : "ไม่มีผล",
        verified: w.on ? "approx" : "unverified",
      },
    ]);
  };
  procBuff(bossSet, combat.bossSet, "combat:boss-set", `เซตการ์ด ${combat.bossSet ?? ""}`,
    `×${BOSS_SET_MULT} ต่อ MVP/Mini/Boss${combat.bossSetEnhance ? ` + Neutral Enhance +${combat.bossSetEnhance}%` : ""} ${BOSS_SET_SECONDS} วิ, CD ${BOSS_SET_COOLDOWN} วิ, ติด ${BOSS_SET_CHANCE * 100}%/ฮิต`, true);
  procBuff(cecil, combat.cecil, "combat:cecil", "เซต Ranger Cecil · Hunting Pulse",
    `×${CECIL_MULT} เฉพาะฮิตที่ไม่คริ (Double Strafe / Focused Shot ที่กดใช้) ${CECIL_SECONDS} วิ, 1 ครั้ง/${CECIL_COOLDOWN} วิ, ติด ${CECIL_CHANCE * 100}%/ฮิต · ตีธรรมดา/เหยี่ยว/หมาป่าคริเสมอจึงไม่ได้`, false);
  procBuff(seeThrough, combat.seeThrough, "combat:see-through", "การ์ด Christmas 2026 · See Through",
    `ไม่สนใจ Final DMG RED เป้า ${SEE_THROUGH_IGNORE * 100}% + ดาเมจกายภาพที่บอสได้รับ +1%/ฮิต สูงสุด ${SEE_THROUGH_STACKS} ชั้น (เต็มใน ~${seeThroughRamp.toFixed(1)} วิ ตามความเร็วยิง) ${SEE_THROUGH_SECONDS} วิ, 1 ครั้ง/${SEE_THROUGH_COOLDOWN} วิ, ติด ${SEE_THROUGH_CHANCE * 100}%/ฮิต`, true);
  if (combat.eternalChaos)
    pushBuff("combat:eternal-chaos", "Eternal Chaos MAX", 1, [
      {
        effect: `Final P.DMG Bonus +${Number(eternalChaosPoints(combat.eternalChaosStat, combat.eternalChaosTotal).toFixed(2))} (${eternalChaosBase(combat.eternalChaosTotal)} จากเลเวลรวม ${combat.eternalChaosTotal ?? 20} + 0.6 × INT/AGI ผู้ร่าย ${combat.eternalChaosStat ?? 0} / 50) ถือว่าติดตลอด; ตรงกับบัฟในเกม 2 รูป`,
        verified: "unverified",
      },
    ]);
  if (combat.eternalChaosShadow)
    pushBuff("combat:eternal-chaos-shadow", "Eternal Chaos (Shadow)", 1, [
      {
        effect: `Final P.DMG Bonus +${Number(eternalChaosShadowPoints(combat.eternalChaosShadowLevel, combat.eternalChaosTotal).toFixed(2))} ((12 + 6 × Lv.${combat.eternalChaosShadowLevel ?? 4}) × เลเวลรวม ${combat.eternalChaosTotal ?? 20} / 20) ถือว่าติดตลอด; ตรงกับบัฟในเกม 2 รูป`,
        verified: "approx",
      },
    ]);
  if (combat.faceworm)
    pushBuff("combat:faceworm", "Faceworm Queen set", 1, [
      { effect: `ฮิตเสริม ${faceworm}% ของโจมตีธรรมดา/Precision (วัด L8a 23.2% ที่ +11)`, verified: "exact" },
    ]);
  if (combat.vesper || combat.mystic)
    pushBuff("combat:stacks", "Vesper / Mystic (ชั้นเต็ม)", 1, [
      ...(combat.vesper ? [{ effect: `Vesper ${VESPER_STACKS} ชั้น: P.ATK +${vesperPerStack(combat.vesperLevel ?? 3).patk * VESPER_STACKS}%, Final DMG +${(vesperPerStack(combat.vesperLevel ?? 3).fdmg * VESPER_STACKS).toFixed(1)}%`, verified: "approx" as Verified }] : []),
      ...(combat.mystic ? [{ effect: `Mystic Longbow ${MYSTIC_STACKS} ชั้น: Neutral Enhance +${mysticPerStack(combat.mysticLevel ?? 2) * MYSTIC_STACKS}%`, verified: "approx" as Verified }] : []),
    ]);

  const list = [...rows.values()];
  const total = list.reduce((n, r) => n + r.total, 0);
  return {
    total,
    dps: total / seconds,
    warnings,
    notes,
    attackRate: rate,
    shadows: statuses,
    buffs,
    sources: list.map((r) => ({
      id: r.id,
      label: r.label,
      perHit: r.hits ? r.total / r.hits : 0,
      critical: r.critical,
      hits: r.hits,
      total: r.total,
      share: total ? r.total / total : 0,
      verified: option.verified === "exact" ? r.verified : "unverified",
      formula: r.formula,
      cappedShare: r.hits ? r.capped / r.hits : 0,
    })),
  };
}

export function compare(
  a: BuildInput,
  b: BuildInput,
  target: TargetInput,
  opts: SimOptions,
  catalog: Catalog,
): CompareResult {
  const ra = simulate(a, target, opts, catalog),
    rb = simulate(b, target, opts, catalog);
  const ids = [...new Set([...ra.sources, ...rb.sources].map((s) => s.id))];
  const hit = (r: SimResult, id: string) => r.sources.find((s) => s.id === id)?.perHit ?? 0;
  const notes: string[] = [];
  const aspd = (x: BuildInput) => [x.baseStats?.["ASPD"], x.baseStats?.["Final ASPD"]].join("/");
  const aspdChanged = aspd(a) !== aspd(b) || ra.attackRate.requested !== rb.attackRate.requested;
  const sameRate = ra.attackRate.effective === rb.attackRate.effective;
  const aspdNoEffect = aspdChanged && sameRate && rb.attackRate.effective >= ATTACK_RATE_CAP;
  if (aspdNoEffect) notes.push(`ASPD/ความเร็วยิงเปลี่ยน แต่ชนเพดาน ${ATTACK_RATE_CAP}/วิ: ไม่มีผล`);
  else if (aspdChanged && sameRate)
    notes.push("ASPD ในพาเนลเปลี่ยน แต่ยังไม่แปลงเป็นความเร็วยิง (ไม่มีเส้นโค้งที่วัดแล้ว): ใส่ attackRate ที่วัดได้");
  return {
    a: ra,
    b: rb,
    perHitChange: ids.map((id) => {
      const x = hit(ra, id),
        y = hit(rb, id);
      return { id, a: x, b: y, pct: x ? ((y - x) / x) * 100 : 0 };
    }),
    totalChangePct: ra.total ? ((rb.total - ra.total) / ra.total) * 100 : 0,
    notes,
    aspdNoEffect,
  };
}
