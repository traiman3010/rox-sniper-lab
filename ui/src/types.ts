import type { OwnedInventory } from "./owned-inventory";
export type Verified = "exact" | "approx" | "unverified";
export interface Property {
  id: number;
  name: string;
  value: number;
  percentage: boolean;
}
export interface Item {
  id: number;
  name: string;
  family: string;
  tier: number;
  slot: string;
  type: number;
  quality: number;
  level: number;
  two: boolean;
  base: Property[];
  refineId: number | null;
  upgradeId: number | null;
  enchantGroup: string | null;
  cardSlots: number[];
  maxHoles: number;
  effects: string[];
  setIds: number[];
  verified: Verified;
  icon?: number[];
}
export interface Card {
  id: number;
  name: string;
  slots: number[];
  quality: number;
  levels: Property[][];
  description: string;
  setIds: number[];
  icon?: number[];
}
export interface EnchantLibrary {
  id: number;
  city: string;
  group: string;
  slots: {
    attrs: {
      propertyId: number;
      name: string;
      percentage: boolean;
      values: number[];
    }[];
  }[];
}
export interface EnchantPick {
  row: number;
  libraryId: number;
  propertyId: number;
  level: number;
}
export interface GearPick {
  slot: string;
  itemId: number;
  refine: number;
  upgrade: number;
  extraHoles: number;
  cards: { id: number; star: number }[];
  enchants: EnchantPick[];
}
export interface BuildInput {
  job: number;
  baseStats?: Record<string, number>;
  gear: GearPick[];
  shadow: { id: number; level: number }[];
  skills: Record<string, number>;
  buffs: string[];
  pet?: { id: number; level: number } | null;
  // Spirit selection, deliberately separate from pets. Engine models the
  // Spooky buff/Elegy by star (approx); permanent spirit stats stay in the panel.
  spirit?: {
    id: "spooky-lamp";
    stars: 1 | 2 | 3 | 4 | 5;
    /** Cooldown override (s); 40 at ★4/★5 in game, game file row says 50. */
    period?: number;
  };
  /** Normal attacks per second sent to the engine (default 5.25, cap 6). */
  attackRate?: number;
  /** Divinity, 8 pieces (one per part). Plain stats only; see divinity.ts. */
  divinity?: DivinityPiece[];
  /** In-combat gear effects (not on the panel). Omitted: defaults from the gear (engine-bridge). */
  combat?: CombatEffects;
}
/** Same shape as the engine's CombatEffects (engine-api.ts). */
export interface CombatEffects {
  tender?: boolean;
  flash?: boolean;
  spear?: boolean;
  nian?: boolean;
  faceworm?: boolean;
  weaponRefine?: number;
  vesper?: boolean;
  vesperLevel?: number;
  mystic?: boolean;
  mysticLevel?: number;
  alien?: boolean;
  /** Day+Night boss card set name (Atlas family); "" = none. */
  bossSet?: string;
  bossSetEnhance?: number;
  cecil?: boolean;
  seeThrough?: boolean;
  eternalChaos?: boolean;
  eternalChaosStat?: number;
  eternalChaosShadow?: boolean;
  eternalChaosShadowLevel?: number;
  eternalChaosTotal?: number;
  ace?: "none" | "shadow" | "shadow+timeholder";
}
export interface DivinityPiece {
  part: number;
  typeId: number;
  level: number;
  deputyIds: number[];
  labels: number[];
  light: boolean;
}
/** data/divinity-ui.json (built by prepare-divinity.mjs; no UIDs). */
export interface DivinityData {
  format: string;
  baseline: string;
  source: string;
  attrs: Record<string, { name: string; pct: boolean }>;
  types: {
    id: number;
    part: number;
    quality: number;
    name: string;
    labelNum: number;
    lightId: number;
    deputyPool: number;
    deputyFirst: number;
    labels: number[];
  }[];
  /** "part:quality:level" -> [attrId, value in catalog units]. */
  main: Record<string, [number, number][]>;
  levels: Record<string, { newDeputy: number[]; light: number[]; max: number }>;
  deputies: Record<string, { id: number; attrs: [number, number][] }[]>;
  labels: { id: number; name: string; group: number; description: string }[];
  groups: Record<string, string>;
  suits: { group: number; need: number; description: string }[];
  lights: { id: number; name: string; tooltip: string }[];
  captured: { size: string; captured: string; pieces: DivinityPiece[] }[];
  owned: DivinityPiece[];
}
export type PresetId = "Large" | "Medium" | "Small" | "PvP";
export interface PresetSnapshot {
  id: PresetId;
  baseline: Catalog["baseline"];
  projection?: Catalog["projection"];
  notes: string[];
}
export interface SavedBuild {
  name: string;
  build: BuildInput;
  presetId?: PresetId;
  baseline?: PresetSnapshot;
  targetId?: string;
}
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
  cappedShare?: number;
}
export interface SimResult {
  total: number;
  dps: number;
  sources: SourceRow[];
  warnings: string[];
  notes?: string[];
  attackRate?: { requested: number; effective: number; capped: boolean; source: string };
  buffs?: { id: string; label: string; uptime: number; verified: Verified; effect: string }[];
  shadows?: { id: number; name: string; level: number; status: string; verified: Verified; effect: string }[];
}
export interface CompareResult {
  a: SimResult;
  b: SimResult;
  perHitChange: { id: string; a: number; b: number; pct: number }[];
  totalChangePct: number;
  notes?: string[];
  aspdNoEffect?: boolean;
}
export interface ResolvedStats {
  panel: Record<string, number>;
  sources: { stat: string; from: string; value: number }[];
  unsupported: string[];
  verified?: Verified;
  /** Projection only: hidden Increase P.ATK bucket of the projected panel. */
  atkBucket?: number;
}
export interface Catalog {
  characterUid?: string;
  presets?: PresetSnapshot[];
  projection?: {
    atkBucket: number;
    dexBucket: number;
    dexAtkCoefficient: number;
    intBucket: number;
    source: string;
    enchantTier: number;
    wargPatkPercent: number;
    /** Preset size the projection was built for (set by convertPreset). */
    size?: string;
  };
  /** In-game multiplier probes (data/preset-measurements.json). `itemPercent` is the
   *  item Increase DEX% / P.ATK% total (percentSums) of the measured baseline. */
  measurements?: {
    size: string;
    presetName: string;
    baselineTimestampUtc: string;
    dexBucket: number;
    atkBucket: number;
    dexAtkCoefficient: number;
    itemPercent?: { dex: number; atk: number };
  }[];
  items: Item[];
  cards: Card[];
  libraries: EnchantLibrary[];
  properties: Record<string, { name: string; percentage: boolean }>;
  refineTables: Record<string, number[][][]>;
  upgradeTables: Record<string, Record<string, number[][]>>;
  /** Equipment Awakening tiers (client data_adventure_resonate). Upgrade `tp` is
   *  [weapon, armor, accessory]; Refine `tp` is [all]. `extra` is the bonus in %. */
  awakening?: Record<'upgrade' | 'refine', { times: number; tp: number[]; extra: number }[]>;
  sets: Record<
    string,
    {
      name: string;
      members: number[][];
      bonuses: { need: number; description: string }[];
    }
  >;
  baseline: {
    name: string;
    level: number;
    captured: string;
    build: BuildInput;
    panel: { id: number; name: string; value: number; percentage: boolean }[];
  };
  targets: {
    id: string;
    name: string;
    kind?: "MVP" | "MINI";
    size?: string;
    /** Final P.DMG RED (boss-targets.json). */
    red?: number;
    level?: number;
    element?: string;
    race?: string;
  }[];
  buffs: {
    id: string;
    label: string;
    description: string;
    supported?: boolean;
  }[];
  spriteColumns: number;
  origin: string;
  divinity?: DivinityData;
  /** What the character owns (data/local-character.json, read only). Absent: Best Build and the Enchant library are hidden. */
  owned?: OwnedInventory;
}
export interface EngineModule {
  engineReady?: boolean;
  loadCatalog: () => Promise<Catalog>;
  resolveStats: (build: BuildInput, catalog: Catalog) => ResolvedStats;
  simulate: (
    build: BuildInput,
    target: { targetId: string },
    options: { seconds: number; stacks: "zero" | "full" | "timeline" },
    catalog: Catalog,
  ) => SimResult;
  compare: (
    a: BuildInput,
    b: BuildInput,
    target: { targetId: string },
    options: { seconds: number; stacks: "zero" | "full" | "timeline" },
    catalog: Catalog,
  ) => CompareResult;
}
