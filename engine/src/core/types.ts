import type {
  RuntimeSkillState,
  SkillMechanicsCatalog,
  SkillMechanicsResult,
} from "./skill-mechanics";
import type {
  CombatLabSettings,
  StatSources,
  SlotConfiguration,
} from "./advanced";
export type Localized = { en: string; th: string };
export interface Parameter {
  order: number;
  value: number | null;
  display: string | null;
}
export interface Tooltip {
  skillId: number;
  parameters: Parameter[];
  text: Localized;
  issues: string[];
}
export interface Attribute {
  attrId: number;
  value: number;
  name: Localized;
  isPercentage: boolean | number;
  displayValue?: number;
}
export interface CatalogProvenance {
  catalogVersion: string;
  modelBaselineVersion: string;
  sourceTable: string;
  sourceRowId: string;
  sourceSha256: string;
  localizationVersion: string;
  combatStatus: string;
}
export interface Equipment {
  id: number;
  name: Localized;
  equipmentType: number;
  qualityId: number;
  slotList: number[];
  improvedLevel: number;
  baseAttributes: Attribute[];
  cardHoles: Record<string, number>;
  suitIds: string[];
  provenance?: CatalogProvenance;
  exclusiveEffects: {
    poolId: number;
    entries: { typeId: number; attribute?: Attribute; tooltip?: Tooltip }[];
  }[];
}
export interface GameCard {
  id: number;
  name: Localized;
  cardSlots: number[];
  effects: {
    typeId: number;
    type: string;
    params: unknown[];
    propertyLevels?: { index: number; attributes: Attribute[] }[];
    resolvedTooltip?: Tooltip;
    localizedCardEffect?: Localized;
  }[];
  effectDescriptions: Record<string, Localized>;
  setRequirements?: {
    id: number;
    components: number[];
    counts: number[];
    effectCardId: number;
    status: string;
  }[];
  provenance?: CatalogProvenance;
}
export interface Skill {
  id: number;
  name: Localized;
  job: number;
  maxLevel: number;
  type: number;
  tooltip: Localized;
  levels: Record<string, Tooltip>;
  factorsByLevel: Record<
    string,
    { FactorOrder: number; FinalFactor: number; Precent: number }[]
  >;
}
export type TargetSize = "Small" | "Medium" | "Large";
export interface Target {
  id: string;
  name: string;
  level: number;
  element: string;
  race: string;
  size: string;
  finalPdmgRed: number;
  pdef: number | null;
  verified: string;
}
export interface Enchant {
  city: string;
  slot: string;
  stat: string;
  perLevel: number;
  type: string;
  target: string | null;
  verified: string;
}
export interface Stats {
  patk: number;
  atkMultiplier: number;
  dex: number;
  int: number;
  increaseDex: number;
  critDamage: number;
  critRate: number;
  critReduction: number;
  finalPhysicalBonus: number;
  physicalBonus: number;
  physicalBonusPercent: number;
  physicalReduction: number;
  finalDamageBonus: number;
  finalDamageReduction: number;
  elementEnhance: number;
  neutralEnhance: number;
  sizeEnhance: number;
  bonusElement: number;
  bonusRace: number;
  attackRate: number;
  nonCritHit: number;
}
export interface Delta {
  dex: number;
  patk: number;
  atkPercent: number;
  critDamage: number;
  finalPhysicalBonus: number;
  elementEnhance: number;
  sizeEnhance: number;
  finalDamageBonus: number;
  physicalBonus: number;
  physicalBonusPercent: number;
  increaseDex: number;
  bonusElement: number;
  bonusRace: number;
}
export type GearSlot =
  | "weapon"
  | "clothes"
  | "cloak"
  | "shoes"
  | "accessory1"
  | "accessory2"
  | "talisman"
  | "headTop"
  | "headMiddle"
  | "headLower";
export interface CardPick {
  id: number;
  slot: GearSlot;
  propertyLevel?: number;
}
export interface ProcRow {
  id: string;
  name: string;
  damage: number;
  rate: number;
  enabled: boolean;
  sourceSkillId?: number;
  category?: "skill" | "bird" | "wolf" | "extra";
  element?: string;
}
export interface FlashSettings {
  enabled: boolean;
  mode: "active" | "average";
  uptimeMode: "manual" | "estimate";
  uptime: number;
  chance: 10 | 20;
  extraEventsPerSecond: number;
  cooldownStarts: "trigger" | "expiry";
  applyToMeasured: boolean;
}
export interface FlashResult {
  enabled: boolean;
  uptime: number;
  multiplier: number;
  eventRate: number;
  criticalWithoutBuff: number;
  criticalWithBuff: number;
}
export interface Build {
  version: 1;
  revision: 2;
  name: string;
  job: number;
  stats: Stats;
  delta: Delta;
  targetId: string;
  targetSizeOverride: TargetSize | null;
  attackElement: string;
  bonusElementTarget: string;
  bonusRaceTarget: string;
  bossRule: boolean;
  targetReductionOverride: number | null;
  gear: Record<GearSlot, number>;
  effects: {
    mysticStacks: number;
    hurtStacks: number;
    targetDebuffed: boolean;
    vesperStacks: number;
    orbUptime: number;
    staticEquipment: boolean;
  };
  skillLevels: Record<string, number>;
  combat: {
    precision: boolean;
    precisionUptime: number;
    precisionAttackRate: number;
    falcon: boolean;
    falconChance: number;
    falconModel: "measured" | "client";
    falconHit: number;
    birdCrit: boolean;
    wolf: boolean;
    wolfChance: number;
    wolfHit: number;
    wolfModel: "measured" | "client";
    execute: boolean;
  };
  cards: CardPick[];
  enchants: {
    index: number;
    level: number;
    awakening: number;
    enabled: boolean;
  }[];
  extraProcs: ProcRow[];
  flash: FlashSettings;
  statSources: StatSources;
  slotConfiguration: Record<GearSlot, SlotConfiguration>;
  mechanics: RuntimeSkillState;
  lab: CombatLabSettings;
}
export interface Catalog {
  equipment: Equipment[];
  cards: GameCard[];
  skills: Skill[];
  targets: Target[];
  enchants: Enchant[];
  elements: { order: string[]; table: Record<string, number[]> };
  audit: {
    cases: {
      id: string;
      case: string;
      expected: number;
      actual: number;
      unit: string;
      matchesPublishedPrecision: boolean;
    }[];
  };
  meta: {
    version: string;
    additiveCatalog?: {
      version: string;
      modelBaselineVersion: string;
      localizationVersion: string;
      counts: {
        addedCards: number;
        namedAddedCards?: number;
        internalUnnamedSetEffectCards?: number;
        addedRelevantEquipment: number;
        latestRawCards: number;
        latestRawEquipment: number;
      };
      status: string;
    };
  };
  mechanics?: SkillMechanicsCatalog;
}
export interface Factor {
  name: string;
  value: number;
  detail: string;
}
export interface DamageResult {
  criticalHit: number;
  expectedHit: number;
  damagePerAttack: number;
  dps: number;
  baselineDps: number;
  gain: number;
  factors: Factor[];
  components: {
    id?: string;
    category?: "normal" | "skill" | "bird" | "wolf" | "extra";
    modeled?: boolean;
    element?: string;
    criticalHit?: number;
    nonCriticalHit?: number;
    name: string;
    hit: number;
    eventsPerSecond: number;
    dps: number;
    source: string;
  }[];
  warnings: string[];
  delta: Delta;
  pendingCards: string[];
  applied: string[];
  flash: FlashResult;
  mechanics?: SkillMechanicsResult;
}
