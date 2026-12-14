import type { Build, Delta, Localized, Target } from "./types";
import { emptyDelta } from "./model";

export type MechanicStatus = "calculated" | "manual" | "unresolved" | "utility";
export interface MechanicFactor {
  order: number;
  value: number | null;
  label: Localized;
  percentage: boolean;
  sourceRowIds: string[];
}
export interface SkillMechanic {
  id: number;
  name: Localized;
  job: number;
  maxLevel: number;
  type: number;
  status: MechanicStatus;
  validation: string;
  category: string;
  summary: string;
  targetApplicability: string[];
  dependencies: number[];
  unknowns: string[];
  factorsByLevel: Record<string, MechanicFactor[]>;
  levels: Record<string, { text: Localized; issues: string[] }>;
  source: { skillId: number; factorSkillId: number; buffIds: number[]; tables: string[] };
  timing: { cooldownMs: number[]; fixedCooldownMs: number[]; castMs: number[]; fixedCastMs: number[] };
  model: Record<string, unknown>;
  shadowNodeIds: number[];
}
export interface ShadowMechanic {
  id: number;
  weaponId: number;
  skillId: number;
  maxLevel: number;
  openLevel: number;
  name: Localized;
  description: Localized;
  relatedSkillIds: number[];
  factorsByLevel: Record<string, MechanicFactor[]>;
  levels: Record<string, { text: Localized; issues: string[] }>;
  propertyLevels: { level: number; attributes: { attrId: number; value: number; name: Localized }[] }[];
  status: MechanicStatus;
  unknowns: string[];
  selection: {
    type: number;
    subtype: number;
    conditionId: number;
    shadowWeaponLevelLimitList: number[];
    skillLevelLimitList: number[];
  };
}
export interface SkillMechanicsCatalog {
  schemaVersion: number;
  baseline: string;
  skills: SkillMechanic[];
  shadowWeapons: { id: number; name: Localized; weaponTypes: number[]; nodeIds: number[] }[];
  shadowNodes: ShadowMechanic[];
  talents: { id: number; job: number; floor: number; requiredJobLevel: number; status: MechanicStatus; unknowns: string[] }[];
  coverage: Record<string, number>;
  limitations: string[];
}
/** New builds must opt in. Final character panels already contain learned passive stats. */
export interface RuntimeSkillState {
  enabled: boolean;
  applyPanelStats: boolean;
  activeSkillIds: number[];
  includedInPanelSkillIds: number[];
  finalPhysicalPenetration: number | null;
  critDamageBonus: number | null;
  targetHpPercent: number;
  targetMaxHp: number;
  nearbyRelevantEnemies: number | null;
  fearBreezeStacks: number;
  aceTamerStacks: number;
  focusedShotMarks: number;
  improveConcentrationActive: boolean;
  trueSightActive: boolean;
  windSignActive: boolean;
  elementalArrowEquipped: boolean;
  elementalArrowArrayActive: boolean;
  birdAvailable: boolean;
  wolfFollowing: boolean;
  mounted: boolean;
  hawkRushBombardActive: boolean;
  targetImmobilized: boolean;
  shadowWeaponId: number;
  shadowNodeLevels: Record<string, number>;
  /** Measured activations/second. No cooldown or cast-duration assumptions are inserted. */
  castsPerSecond: Record<string, number>;
  targetCount: number;
  allowTooltipDamageModels: boolean;
}
export function defaultRuntimeSkillState(): RuntimeSkillState {
  return {
    enabled: false, applyPanelStats: false, activeSkillIds: [], includedInPanelSkillIds: [],
    finalPhysicalPenetration: null, critDamageBonus: null, targetHpPercent: 100,
    targetMaxHp: 0, nearbyRelevantEnemies: null, fearBreezeStacks: 0,
    aceTamerStacks: 0, focusedShotMarks: 0, improveConcentrationActive: false,
    trueSightActive: false, windSignActive: false, elementalArrowEquipped: false,
    elementalArrowArrayActive: false, birdAvailable: false, wolfFollowing: false,
    mounted: false, hawkRushBombardActive: false, targetImmobilized: false,
    shadowWeaponId: 150002, shadowNodeLevels: {}, castsPerSecond: {}, targetCount: 1,
    allowTooltipDamageModels: false,
  };
}
export interface SkillStatContribution {
  skillId: number;
  name: string;
  delta: Partial<Delta>;
  excludedAsPanelStat: boolean;
  explanation: string;
}
export interface SkillDamagePacket {
  skillId: number;
  name: string;
  category: "skill" | "bird" | "wolf" | "extra-normal" | "trap" | "splash" | "true";
  element: string;
  basis: "patk" | "bird" | "target-max-hp";
  coefficient: number;
  flatDamage: number;
  /** Bird formula before coefficient, or target Max HP. P.ATK is supplied by the engine. */
  basisValue?: number;
  hitsPerActivation: number;
  eventsPerSecond: number | null;
  canCrit: boolean | null;
  ignoreDefense: boolean;
  ignoreSize: boolean;
  multiplier: number;
  procEligible: boolean | null;
  validation: string;
  warnings: string[];
}
export interface SkillProcRule {
  skillId: number;
  name: string;
  chance: number;
  cooldownSeconds: number;
  trigger: string;
  eventsPerSecond: number | null;
  validation: string;
}
export interface SkillMechanicsResult {
  enabled: boolean;
  delta: Delta;
  statContributions: SkillStatContribution[];
  packets: SkillDamagePacket[];
  procRules: SkillProcRule[];
  targetFinalPhysicalReductionIgnore: number;
  windResistanceReduction: number;
  beastDamageMultiplier: number;
  elementalArrowMultiplier: number;
  targetMarkMultiplier: number;
  pveDamageBonus: number;
  warnings: string[];
  unresolvedSkillIds: number[];
}

export function mechanicFactor(catalog: SkillMechanicsCatalog, id: number, level: number, order: number): number | null {
  const s = catalog.skills.find((row) => row.id === id);
  if (!s || !Number.isInteger(level) || level < 1 || level > s.maxLevel) return null;
  return s.factorsByLevel[String(level)]?.find((f) => f.order === order)?.value ?? null;
}

export interface SkillEvaluationContext {
  target?: Target;
  attackEventsPerSecond?: number;
  dex?: number;
  int?: number;
}
const finiteNonnegative = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
const bounded = (value: number, max: number) => Math.min(max, finiteNonnegative(value));
const stack = (value: number, max: number) => Math.floor(bounded(value, max));

/**
 * Returns raw packets and explicitly owned stat candidates. It never multiplies
 * final damage or schedules unknown proc rolls. The engine must expose source
 * models as provisional and must not apply candidates a second time to panel stats.
 */
export function evaluateSkillMechanics(
  build: Build & { mechanics?: RuntimeSkillState },
  catalog: SkillMechanicsCatalog,
  state: RuntimeSkillState = build.mechanics ?? defaultRuntimeSkillState(),
  context: SkillEvaluationContext = {},
): SkillMechanicsResult {
  const result: SkillMechanicsResult = {
    enabled: state.enabled, delta: emptyDelta(), statContributions: [], packets: [], procRules: [],
    targetFinalPhysicalReductionIgnore: 0, windResistanceReduction: 0,
    beastDamageMultiplier: 1, elementalArrowMultiplier: 1, targetMarkMultiplier: 1,
    pveDamageBonus: 0, warnings: [], unresolvedSkillIds: [],
  };
  if (!state.enabled) return result;
  if (catalog.baseline !== "4.2.5.260928.2") {
    result.warnings.push("Skill mechanics baseline does not match 4.2.5.260928.2; no contributions applied");
    return result;
  }
  const dex = finiteNonnegative(context.dex ?? build.stats.dex);
  const int = finiteNonnegative(context.int ?? build.stats.int);
  const skillLevel = (id: number) => {
    const s = catalog.skills.find((row) => row.id === id);
    const lv = build.skillLevels[String(id)] ?? 0;
    return s && Number.isInteger(lv) && lv > 0 && lv <= s.maxLevel ? lv : 0;
  };
  const f = (id: number, order: number) => mechanicFactor(catalog, id, skillLevel(id), order);
  const has = (id: number) => skillLevel(id) > 0;
  const selected = (id: number) => has(id) && state.activeSkillIds.includes(id);
  const rate = (id: number) => {
    const raw = state.castsPerSecond[String(id)];
    return raw === undefined ? null : finiteNonnegative(raw);
  };
  const ownStat = (id: number, delta: Partial<Delta>, explanation: string) => {
    const excluded = !state.applyPanelStats || state.includedInPanelSkillIds.includes(id);
    result.statContributions.push({ skillId: id, name: catalog.skills.find((s) => s.id === id)?.name.en
      ?? catalog.shadowNodes.find((s) => s.id === id)?.name.en ?? String(id),
      delta, excludedAsPanelStat: excluded, explanation });
    if (!excluded) for (const [key, value] of Object.entries(delta)) {
      result.delta[key as keyof Delta] += value ?? 0;
    }
  };
  const nodes = catalog.shadowNodes.filter((n) => n.weaponId === state.shadowWeaponId
    && Number.isInteger(state.shadowNodeLevels[String(n.id)])
    && state.shadowNodeLevels[String(n.id)] > 0 && state.shadowNodeLevels[String(n.id)] <= n.maxLevel);
  const sf = (id: number, order: number) => {
    const node = nodes.find((n) => n.id === id);
    return node?.factorsByLevel[String(state.shadowNodeLevels[String(id)])]?.find((r) => r.order === order)?.value ?? 0;
  };
  const containsNode = (id: number) => nodes.some((n) => n.id === id);
  for (const node of nodes) {
    const attrs = node.propertyLevels.find((p) => p.level === state.shadowNodeLevels[String(node.id)])?.attributes ?? [];
    const map: Record<number, keyof Delta> = { 5: "dex", 10: "patk", 22: "critDamage", 49: "atkPercent",
      71: "finalPhysicalBonus", 301: "physicalBonus", 309: "increaseDex", 377: "physicalBonusPercent" };
    const delta: Partial<Delta> = {};
    for (const a of attrs) {
      const key = map[a.attrId];
      if (key) delta[key] = (delta[key] ?? 0) + a.value * ([5, 10, 301].includes(a.attrId) ? 1 : 100);
      else if (a.attrId >= 146 && a.attrId <= 155) {
        const element = ["Neutral", "Fire", "Water", "Wind", "Earth", "Poison", "Holy", "Shadow", "Ghost", "Undead"][a.attrId - 146];
        if (element === build.attackElement) delta.elementEnhance = (delta.elementEnhance ?? 0) + a.value * 100;
      } else if (a.attrId >= 120 && a.attrId <= 122 && context.target) {
        if (context.target.size === ["Large", "Medium", "Small"][a.attrId - 120])
          delta.sizeEnhance = (delta.sizeEnhance ?? 0) + a.value * 100;
      }
    }
    if (Object.keys(delta).length) ownStat(node.id, delta, "Shadow property table; selected learned level, exclude if in final panel");
  }
  // Add stat candidates only for clearly identified source fields.
  if (has(1510124)) ownStat(1510124, { patk: int * 4 }, "Steel Crow: four raw P.ATK per INT; panel may already contain it");
  if (has(1513003) && int > 3000) ownStat(1513003, { patk: (int - 3000) * 4 }, "Nature Friendly: INT above 3000 grants four raw P.ATK each; interaction with Steel Crow needs test");
  if (has(1512001) && (state.wolfFollowing || state.mounted)) {
    const amount = f(1512001, state.mounted ? 3 : 4);
    if (amount !== null) ownStat(1512001, { atkPercent: amount }, "Warg Rider ATK% branch; additive ATK bucket is provisional");
  }
  if (has(1512007)) {
    const amount = f(1512007, 1);
    if (amount !== null && state.fearBreezeStacks > 0)
      ownStat(1512007, { finalPhysicalBonus: amount * stack(state.fearBreezeStacks, 6) }, "Fear Breeze: kill stacks, maximum six; twelve-second duration");
  }
  if (has(1500124) && state.nearbyRelevantEnemies !== null) {
    if (state.nearbyRelevantEnemies >= 0 && state.nearbyRelevantEnemies <= 1) {
      const amount = f(1500124, 2);
      if (amount !== null) ownStat(1500124, { finalDamageBonus: amount }, "Vulture's Eye: at most one relevant unit within four meters");
    } else result.warnings.push("Vulture's Eye penalty branch is unresolved because skill and buff descriptions disagree");
  }
  if (has(1500125) && state.improveConcentrationActive) {
    result.targetFinalPhysicalReductionIgnore = bounded(f(1500125, 1) ?? 0, 100) / 100;
    result.warnings.push("Improve Concentration ignores a proportion of Final P.DMG RED; multiplication order needs calibration");
  }
  if (has(1511124) && state.trueSightActive) {
    result.pveDamageBonus = f(1511124, 1) ?? 0;
    if (state.finalPhysicalPenetration === null || state.critDamageBonus === null)
      result.warnings.push("True Sight branch requires Final P.PEN and Crit DMG Bonus excluding base critical damage");
    else if (2 * state.finalPhysicalPenetration > state.critDamageBonus)
      ownStat(1511124, { atkPercent: f(1511124, 2) ?? 0 }, "True Sight PEN branch; PEN stat itself is not part of critical formula");
    else if (2 * state.finalPhysicalPenetration < state.critDamageBonus)
      ownStat(1511124, { atkPercent: f(1511124, 3) ?? 0, critDamage: f(1511124, 4) ?? 0 }, "True Sight Crit branch; panel ownership must be explicit");
    else result.warnings.push("True Sight equality branch is unspecified; no branch stat bonus applied");
    if (containsNode(15000225)) ownStat(15000225, { finalPhysicalBonus: sf(15000225, 2) }, "Longbow Shadow True Sight PvE Final P.DMG bonus");
    result.warnings.push("True Sight PvE damage bonus bucket is unresolved; expose separately rather than silently map to Final DMG");
  }
  const aceMax = 3 + Math.floor(sf(15000230, 2));
  if (has(1511133)) {
    result.beastDamageMultiplier = 1 + ((f(1511133, 1) ?? 0) + sf(15000230, 1)) * stack(state.aceTamerStacks, aceMax) / 100;
    if (state.aceTamerStacks > 0) result.warnings.push("Ace Tamer: EN client specifies Beast Attack; exact bird/wolf eligibility, trigger order and stacking bucket still need in-game verification. Not a normal-arrow damage bonus.");
  }
  if (has(1510133)) result.targetMarkMultiplier = 1 + stack(state.focusedShotMarks, 5) * 0.08;
  if (has(1500130) && state.elementalArrowEquipped) {
    result.elementalArrowMultiplier = 1 + (f(1500130, 1) ?? 0) / 100;
    result.warnings.push("Elemental Arrow multiplier is a candidate for named eligible attacks; arrow-specific bonus stacking remains manual");
  }
  if (has(1513006) && state.windSignActive) result.windResistanceReduction = (f(1513006, 2) ?? 0) / 100;
  // Competing upgraded/basic Shadow nodes cannot safely be added twice.
  const exclusive = (a: number, b: number) => {
    if (containsNode(a) && containsNode(b)) {
      result.warnings.push(`Shadow ${a} and ${b}: simultaneous proc-node stacking unknown; automatic pair contribution skipped`);
      return false;
    }
    return true;
  };
  const falconPair = exclusive(15000222, 15000224);
  const falconDamagePair = exclusive(15000226, 15000228);
  const falconChance = bounded(10 + (has(1511134) ? f(1511134, 1) ?? 0 : 0)
    + (falconPair ? sf(15000222, 1) + sf(15000224, 1) : 0), 100) / 100;
  const wolfChance = bounded(2 + (has(1511134) ? f(1511134, 2) ?? 0 : 0)
    + (has(1513012) && state.wolfFollowing ? f(1513012, 1) ?? 0 : 0) + sf(15000233, 1), 100) / 100;
  const proc = (skillId: number, name: string, chance: number, cd: number, trigger: string) => {
    result.procRules.push({ skillId, name, chance, cooldownSeconds: cd, trigger,
      eventsPerSecond: rate(skillId), validation: "client-tooltip; proc timing and per-arrow rolls require calibration" });
  };
  if (has(1500123)) proc(1500123, "Owl's Eye", 1, 8, "next eligible attack after eight-second interval");
  if (has(1510122) && state.birdAvailable) proc(1510122, "Falconry Mastery", falconChance, 0, "normal attack; Precision eligible, splash excluded");
  if (has(1512004) && state.wolfFollowing) proc(1512004, "Prowling Wolf", wolfChance, 0, "normal attack; Precision eligible, splash excluded");
  if (has(1513003) && state.birdAvailable) {
    proc(1513003, "Nature Friendly", bounded((f(1513003, 1) ?? 0) + sf(15000258, 2), 100) / 100,
      Math.max(0, 3 - sf(15000258, 1)), "conditional on Falconry not triggering; selection and shared cooldown unknown");
    result.unresolvedSkillIds.push(1513003);
  }
  if (has(1513004) && state.wolfFollowing) proc(1513004, "Wolf Fang", bounded(f(1513004, 2) ?? 0, 100) / 100, 0, "conditional on Prowling Wolf not triggering");
  if (has(1513006)) proc(1513006, "Wind Sign", bounded(f(1513006, 1) ?? 0, 100) / 100, 20, "eligible active shooting damage; normal/Precision not in source list");
  const shadowTrigger = (a: number, b: number, skill: number, name: string) => {
    if (!exclusive(a, b)) return;
    const id = containsNode(b) ? b : containsNode(a) ? a : 0;
    if (!id) return;
    proc(id, name, bounded(sf(id, 1), 100) / 100, 0, `normal attack triggers skill ${skill} at Lv.${sf(id, 2)}`);
  };
  shadowTrigger(15000217, 15000219, 1500121, "Shadow Double Strafe");
  shadowTrigger(15000221, 15000223, 1510133, "Shadow Focused Shot");
  if (!state.allowTooltipDamageModels) {
    result.warnings.push("Source damage packets disabled: enable provisional tooltip models or use measured skill damage");
    return result;
  }
  // The Shadow source specifies a proc skill level independently of learned level.
  for (const [a, b, sourceId, name] of [
    [15000217, 15000219, 1500121, "Shadow Double Strafe"],
    [15000221, 15000223, 1510133, "Shadow Focused Shot"],
  ] as const) {
    if (containsNode(a) && containsNode(b)) continue;
    const nodeId = containsNode(b) ? b : containsNode(a) ? a : 0;
    if (!nodeId) continue;
    const level = sf(nodeId, 2);
    const coefficient = mechanicFactor(catalog, sourceId, level, 1);
    const flat = mechanicFactor(catalog, sourceId, level, 2);
    if (coefficient === null || flat === null) {
      result.warnings.push(`${name}: source proc level has no unambiguous factors`);
      continue;
    }
    result.packets.push({ skillId: nodeId, name, category: "skill", element: build.attackElement,
      basis: "patk", coefficient: coefficient / 100, flatDamage: flat,
      hitsPerActivation: 1, eventsPerSecond: rate(nodeId), canCrit: true,
      ignoreDefense: false, ignoreSize: false, multiplier: 1, procEligible: null,
      validation: "client-Shadow-proc-tooltip; server trigger chaining unvalidated",
      warnings: ["Proc skill level is set by Shadow node; recurrence and extra debuff refresh need calibration", "Proc chaining into other effects is unknown"] });
  }
  const critCondition = state.finalPhysicalPenetration === null ? null : build.stats.critRate > state.finalPhysicalPenetration;
  const hawk = has(1513002) && dex > int;
  const crow = (f(1510124, 1) ?? 0) + Math.max(int, dex) * (f(1510124, 2) ?? 0) / 100;
  const birdBasis = crow + Math.pow((hawk ? dex : int) / 8, 1.8) + (hawk ? int : dex) * 2;
  for (const s of catalog.skills) {
    if (!has(s.id)) continue;
    const isPassivePacket = [1500123, 1510122, 1512004].includes(s.id);
    if (!isPassivePacket && !selected(s.id)) continue;
    if (s.status !== "calculated" || !["skill", "bird", "wolf", "extra-normal", "trap", "normal-replacement"].includes(s.category)) {
      if (s.status === "manual" || s.status === "unresolved") {
        result.unresolvedSkillIds.push(s.id);
        result.warnings.push(`${s.name.en || s.id}: ${s.unknowns.join("; ") || "manual calibration required"}`);
      }
      continue;
    }
    if (s.category === "bird" && !state.birdAvailable) continue;
    if (s.model.requiresFollowing && !state.wolfFollowing) continue;
    if (s.model.requiresMounted && !state.mounted) continue;
    if (s.id === 1513001 && state.aceTamerStacks <= 0) continue;
    if (s.id === 1513007 && !state.windSignActive) continue;
    const coefficientOrder = Number(s.model.coefficientOrder);
    let coefficient = f(s.id, coefficientOrder);
    if (coefficient === null) { result.unresolvedSkillIds.push(s.id); continue; }
    let flatDamage = f(s.id, Number(s.model.flatOrder)) ?? 0;
    let hits = Number(s.model.hits ?? 1);
    const bird = s.category === "bird";
    const wolf = s.category === "wolf";
    const category = s.category === "normal-replacement" ? "extra-normal" : s.category as SkillDamagePacket["category"];
    let multiplier = bird || wolf ? result.beastDamageMultiplier : 1;
    let canCrit: boolean | null = null;
    const warnings = [...s.unknowns];
    if (bird) {
      if (hawk) {
        const order: Record<number, number> = { 1510122: 3, 1510123: 4, 1511121: 5, 1513001: 6 };
        coefficient = f(1513002, order[s.id]) ?? coefficient;
        flatDamage = 0;
      }
      if (has(1513002)) canCrit = critCondition;
      else canCrit = false;
      if (selected(s.id) && has(1513002)) multiplier *= 1 + (f(1513002, 2) ?? 0) / 100;
      if (s.id === 1513001) hits = stack(state.aceTamerStacks, aceMax);
      warnings.push("Steel Crow uses higher INT/DEX provisionally; resolve selection in game");
      if (s.id === 1510122 && falconPair && (containsNode(15000222) || containsNode(15000224))) {
        warnings.push("Shadow INT+DEX extra bird damage is not added automatically: Sacred versus ordinary P.DMG and coefficient placement need calibration");
      }
      if (s.id === 1510122 && falconDamagePair) multiplier *= 1 + (sf(15000226, 1) + sf(15000228, 1)) / 100;
    } else {
      coefficient /= 100;
      if (s.id === 1500123) canCrit = critCondition;
      if (s.id === 1512009) { canCrit = true; warnings.push("Replacement packet must replace baseline attacks during its uptime; never add all three arrows to unchanged normal DPS"); }
      if (wolf) {
        canCrit = has(1513004) ? critCondition : false;
        if (s.id === 1512004 && state.targetHpPercent < 20) multiplier *= 1 + (f(1512004, 2) ?? 0) / 100;
        if (has(1513004) && int > dex) warnings.push("Wolf Fang INT coefficient growth is manual because cap interpretation is unresolved");
      }
      if (s.id === 1511131) multiplier *= 1.5;
      if (s.id === 1513008) multiplier *= 1 + Math.min(200, Math.max(0, stack(state.targetCount, 1000) - 1) * 20) / 100;
      if (s.category === "trap") {
        if (has(1513010)) multiplier *= 1 + (f(1513010, 1) ?? 0) / 100;
        if (has(1511126) && state.targetImmobilized) multiplier *= 1 + (f(1511126, 4) ?? 0) / 100;
        warnings.push("Trap bonus buckets and boss CC immunity require calibration");
      }
    }
    const packet: SkillDamagePacket = { skillId: s.id, name: s.name.en, category,
      element: s.model.element === "weapon" ? build.attackElement : String(s.model.element ?? "Neutral"),
      basis: bird ? "bird" : "patk", coefficient, flatDamage, ...(bird ? { basisValue: birdBasis } : {}),
      hitsPerActivation: hits, eventsPerSecond: rate(s.id), canCrit,
      ignoreDefense: bird, ignoreSize: bird || wolf, multiplier,
      procEligible: s.id === 1512009 ? true : s.id === 1500123 ? null : false,
      validation: "provisional-client-tooltip-arithmetic; server multipliers and rolls not validated", warnings };
    result.packets.push(packet);
    if (s.id === 1512006) result.packets.push({ ...packet, name: `${s.name.en} · Storm Zone`,
      coefficient: (f(s.id, 2) ?? 0) / 100, flatDamage: 0, hitsPerActivation: 6,
      warnings: [...warnings, "Zone assumes six ticks starting at 0.5 seconds; no additional time-zero tick"] });
  }
  result.unresolvedSkillIds = [...new Set(result.unresolvedSkillIds)];
  result.warnings = [...new Set(result.warnings)];
  return result;
}
