import registry from "../../../data/effect-rules.json";

export type CombatCategory = "normal" | "skill" | "bird" | "wolf" | "extra";
export type EffectId =
  | "tiger"
  | "faceworm"
  | "ultraman"
  | "tenma"
  | "mystic"
  | "vesper"
  | "golden-orb"
  | "hurt-mind"
  | "cat-bell"
  | "greed"
  | "flash";

export interface EffectRule {
  id: EffectId;
  label: string;
  kind: string;
  version: string;
  evidence: string;
  combatVerified: boolean;
  sourcePath: string;
  skillIds: number[];
  setId?: number;
  equipmentIds?: number[];
  members?: { id: number; count: number; name: string }[];
  tooltip: { en: string; th: string };
  categories: CombatCategory[];
  durationSeconds: number;
  cooldownSeconds: number;
  maxStacks: number;
  chancePercent: number | null;
  chanceOptions?: number[];
  coefficients: Record<string, number>;
  levels?: Record<string, Record<string, number>>;
  stackingGroup: string;
  requirements: string[];
  uncertainties: string[];
}

/** Authoritative client facts for this app version; server behaviour is separate. */
export const EFFECT_RULES = registry.rules as unknown as EffectRule[];
export const EFFECT_BASELINE_VERSION = registry.baselineVersion;

export type CooldownStart = "trigger" | "expiry";
export type StackExpiry = "refresh-all" | "individual";
export type BossStacking = "additive" | "independent" | "highest";
export type FlashBucket = "independent" | "boss-additive" | "final-damage";

/** Measured intervals bypass proc/ICD assumptions but do not prove a damage bucket. */
export interface ManualEffectInterval {
  start: number;
  end: number;
  stacks: number;
}

export interface EffectSelection {
  id: EffectId;
  enabled: boolean;
  improvedLevel: number;
  chancePercent?: number;
  cooldownStarts?: CooldownStart;
  stackExpiry?: StackExpiry;
  /** No summon/extra event is eligible by default; choose after measuring it. */
  eligibleCategories?: CombatCategory[];
  /** Stat buffs affecting summon damage are also a separate, explicit choice. */
  affectedCategories?: CombatCategory[];
  /** Unknown server event order: the default scenario is buff after damage. */
  activationOrder?: "before-hit" | "after-hit";
  cooldownSeconds?: number;
  durationSeconds?: number;
  maxStacks?: number;
  /** Explicit measured override, in percentage points. */
  coefficientOverrides?: Record<string, number>;
  weaponRefine?: number;
  facewormRefineCap?: "weapon-level-10" | "ten-increments";
  facewormCoefficient?: number;
  tenmaElement?: "Neutral" | "Shadow";
  flashDamageBucket?: FlashBucket;
  /** True means these effects were NOT already included in character stats. */
  includeStaticStats?: boolean;
  manualIntervals?: ManualEffectInterval[];
  note?: string;
}

export function effectRule(id: EffectId): EffectRule {
  const found = EFFECT_RULES.find((rule) => rule.id === id);
  if (!found) throw new Error(`Unknown effect rule: ${id}`);
  return found;
}

/** Deliberately leaves unresolved server choices unset. */
export function createEffectSelection(id: EffectId): EffectSelection {
  return { id, enabled: false, improvedLevel: 0 };
}

export function effectCoefficients(
  selection: EffectSelection,
): Record<string, number> {
  const rule = effectRule(selection.id);
  const level = String(selection.improvedLevel);
  if (rule.levels && !rule.levels[level]) {
    throw new Error(
      `${rule.label}: improved level ${level} has no source-backed coefficients`,
    );
  }
  return {
    ...rule.coefficients,
    ...rule.levels?.[level],
    ...selection.coefficientOverrides,
  };
}

export function facewormCoefficient(
  selection: EffectSelection,
  poisoned: boolean,
): number | null {
  if (selection.facewormCoefficient !== undefined)
    return selection.facewormCoefficient;
  const base = poisoned ? 0.6 : 0.1;
  const refine = selection.weaponRefine ?? 0;
  if (refine <= 5) return base;
  if (!selection.facewormRefineCap) return null;
  const levels = Math.min(
    selection.facewormRefineCap === "weapon-level-10" ? 5 : 10,
    refine - 5,
  );
  return base + levels * 0.022;
}

/** Composition does not assert that these sets can coexist in legal card slots. */
export function completedCardEffects(cardIds: readonly number[]): EffectId[] {
  const counts = new Map<number, number>();
  for (const id of cardIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  return EFFECT_RULES.filter((r) =>
    r.members?.every((m) => (counts.get(m.id) ?? 0) >= m.count),
  ).map((r) => r.id);
}
