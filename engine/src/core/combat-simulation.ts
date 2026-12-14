import {
  effectCoefficients,
  effectRule,
  facewormCoefficient,
} from "./effect-rules";
import type {
  BossStacking,
  CombatCategory,
  EffectId,
  EffectRule,
  EffectSelection,
} from "./effect-rules";
import { AceTamerClock, type AceTamerScenario } from "./ace-tamer";
import {
  TargetDebuffClock,
  type TargetDebuffDefinition,
  type TargetDebuffSnapshot,
} from "./target-debuffs";

export interface SimulationTarget {
  kind: "normal" | "MVP" | "MINI" | "Boss";
  element: string;
  race?: string;
  size?: string;
  poisoned?: boolean;
  statuses?: string[];
}

/** These must describe the SAME unbuffed hit inputs, never already-procced hits. */
export interface SimulationBaseline {
  critDamageMultiplier: number;
  atkMultiplier: number;
  elementEnhancePercent: number;
  shadowEnhancePercent?: number;
  finalDamageBonusPercent: number;
  bossDamagePercent?: number;
  raceDamagePercent?: number;
  targetElementBonusPercent?: number;
}

export interface CombatModifiers {
  critDamageBonus: number;
  neutralEnhance: number;
  shadowEnhance: number;
  atkPercent: number;
  finalDamageBonus: number;
  bossDamagePercent: number;
  raceDamagePercent: number;
  targetElementBonusPercent: number;
  independentMultiplier: number;
}

export interface ScheduledComponent {
  id: string;
  label: string;
  category: CombatCategory;
  hit: number;
  criticalHit?: number;
  /** Percentage points, 0–100. No critical hit input means no crit roll. */
  critChance?: number;
  /** Damage packets per second, not necessarily casts per second. */
  rate: number;
  element: string;
  /** Regular cadence start; for triggered components, minimum generated-hit time. */
  startAt?: number;
  /** Exact measured / derived packet timings replace the regular cadence. */
  times?: number[];
  /** One seeded roll per eligible base normal/skill packet; replaces rate/times. */
  triggeredBy?: {
    categories: CombatCategory[];
    sourceIds?: string[];
    chancePercent: number;
    cooldownSeconds?: number;
    delaySeconds?: number;
    /** Evaluate only when this triggered component fails on the SAME base packet. */
    afterFailureOf?: string;
    /**
     * Default: an eligible parent must fail its chance roll. Explicit
     * not-triggered additionally treats a matching parent's own cooldown as
     * failure. Category/source/dependency ineligibility never qualifies.
     */
    failureMode?: "failed-roll" | "not-triggered";
    /**
     * Control-only proc: roll this gate once, then emit one ready candidate.
     * Weights and each candidate's cooldown are explicit scenario inputs.
     * Candidate components must have rate0 and no independent trigger/times.
     */
    chooseOneReady?: {
      candidates: {
        componentId: string;
        weight: number;
        cooldownSeconds: number;
      }[];
      /** Explicit scenario policy, not an inferred game rule. */
      allUnavailable: "skip";
    };
  };
  canTriggerEffects?: boolean;
  /** Measured components stay fixed unless this is explicitly enabled. */
  applyDynamicEffects?: boolean;
  /** Buff sensitivity is a separate choice for summon/true damage components. */
  sensitivities?: Partial<Record<keyof CombatModifiers, boolean>>;
  /** Explicit beast-only stack scenario. Consumption emits one packet/stack. */
  ace?: { gainStack: boolean; consumeAll?: { hitSpacingSeconds: number } };
}

export interface CombatEvent {
  time: number;
  sourceId: string;
  category: CombatCategory;
  element: string;
  critical: boolean;
  baseHit: number;
  component: ScheduledComponent;
  beastMultiplier?: number;
  targetDebuffs?: TargetDebuffSnapshot;
}

export interface CombatSimulationInput {
  duration: number;
  seed: number;
  attackRate: number;
  criticalChance: number;
  normal: {
    nonCriticalHit: number;
    criticalHit: number;
    element: string;
    applyDynamicEffects?: boolean;
  };
  target: SimulationTarget;
  baseline: SimulationBaseline;
  components?: ScheduledComponent[];
  aceTamer?: AceTamerScenario;
  targetDebuffs?: TargetDebuffDefinition[];
  effects: EffectSelection[];
  /** Unknown Ultraman/Tenma relation MUST be selected; never inferred as additive. */
  bossStacking?: BossStacking;
  traceLimit?: number;
  /** Recompute through the exact damage engine when available. */
  resolveHit?: (event: CombatEvent, modifiers: CombatModifiers) => number;
}

export interface ComponentSimulationResult {
  id: string;
  label: string;
  category: CombatCategory;
  hits: number;
  criticalHits: number;
  damage: number;
  unbuffedDamage: number;
  dps: number;
}

export interface EffectSimulationResult {
  id: EffectId;
  label: string;
  triggers: number;
  uptime: number;
  meanStacks: number;
  peakStacks: number;
  /** Ordered incremental attribution, not an independent counterfactual. */
  contributedDamage: number;
  dps: number;
  included: boolean;
  excludedReason?: string;
}

export interface SimulationTrace {
  time: number;
  type: "hit" | "trigger" | "expire" | "manual";
  sourceId: string;
  damage?: number;
  critical?: boolean;
  stacks?: number;
  active?: Record<string, number>;
}

export interface CombatSimulationResult {
  duration: number;
  seed: number;
  totalDamage: number;
  dps: number;
  components: ComponentSimulationResult[];
  effects: EffectSimulationResult[];
  trace: SimulationTrace[];
  traceTruncated: boolean;
  curve: {
    time: number;
    damage: number;
    dps: number;
    cumulativeDamage: number;
  }[];
  warnings: string[];
  attributionOrder: EffectId[];
  assumptions: string[];
  aceTamer?: {
    peakStacks: number;
    endStacks: number;
    gained: number;
    consumed: number;
  };
  targetDebuffs?: {
    id: string;
    endStacks: number;
    peakStacks: number;
    gained: number;
  }[];
}

const EPS = 1e-9;
const MAX_PACKETS = 250_000;
const CATEGORY_SET = new Set<CombatCategory>([
  "normal",
  "skill",
  "bird",
  "wolf",
  "extra",
]);
const STATIC_IDS = new Set<EffectId>(["cat-bell", "greed", "faceworm"]);

export function emptyCombatModifiers(): CombatModifiers {
  return {
    critDamageBonus: 0,
    neutralEnhance: 0,
    shadowEnhance: 0,
    atkPercent: 0,
    finalDamageBonus: 0,
    bossDamagePercent: 0,
    raceDamagePercent: 0,
    targetElementBonusPercent: 0,
    independentMultiplier: 1,
  };
}

function validNumber(
  value: number,
  label: string,
  min = 0,
  max = Number.MAX_VALUE,
) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be finite and between ${min} and ${max}`);
  }
}

/** Reproducible PRNG. Every effect has its own stream to isolate enable/disable comparisons. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function streamSeed(seed: number, id: string) {
  let hash = (seed ^ 2166136261) >>> 0;
  for (const char of id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash;
}

/**
 * Fallback ratio model for measured hits. This cannot reconstruct a flat P.DMG
 * bonus or a server defence bucket from one observed hit. Supply resolveHit for
 * the exact formula; use sensitivities to keep true-damage summons separate.
 */
export function resolveRatioHit(
  event: CombatEvent,
  modifiers: CombatModifiers,
  baseline: SimulationBaseline,
): number {
  const sensitive = (key: keyof CombatModifiers) =>
    event.component.sensitivities?.[key] !== false;
  const ratio = (base: number, delta: number) =>
    Math.max(0, base + delta) / base;
  let hit = event.baseHit;
  if (sensitive("atkPercent"))
    hit *= ratio(baseline.atkMultiplier, modifiers.atkPercent / 100);
  if (event.critical && sensitive("critDamageBonus")) {
    hit *= ratio(
      baseline.critDamageMultiplier,
      modifiers.critDamageBonus / 100,
    );
  }
  if (sensitive("finalDamageBonus")) {
    hit *= ratio(
      1 + baseline.finalDamageBonusPercent / 100,
      modifiers.finalDamageBonus / 100,
    );
  }
  if (event.element === "Neutral" && sensitive("neutralEnhance")) {
    hit *= ratio(
      1 + baseline.elementEnhancePercent / 100,
      modifiers.neutralEnhance / 100,
    );
  }
  if (event.element === "Shadow" && sensitive("shadowEnhance")) {
    hit *= ratio(
      1 + (baseline.shadowEnhancePercent ?? 0) / 100,
      modifiers.shadowEnhance / 100,
    );
  }
  if (sensitive("bossDamagePercent")) {
    hit *= ratio(
      1 + (baseline.bossDamagePercent ?? 0) / 100,
      modifiers.bossDamagePercent / 100,
    );
  }
  if (sensitive("raceDamagePercent")) {
    hit *= ratio(
      1 + (baseline.raceDamagePercent ?? 0) / 100,
      modifiers.raceDamagePercent / 100,
    );
  }
  if (sensitive("targetElementBonusPercent")) {
    hit *= ratio(
      1 + (baseline.targetElementBonusPercent ?? 0) / 100,
      modifiers.targetElementBonusPercent / 100,
    );
  }
  if (sensitive("independentMultiplier"))
    hit *= modifiers.independentMultiplier;
  return Math.max(0, hit);
}

interface RuntimeEffect {
  selection: EffectSelection;
  rule: EffectRule;
  coefficients: Record<string, number>;
  chance: number;
  duration: number;
  cooldown: number;
  cap: number;
  expiries: number[];
  stacks: number;
  availableAt: number;
  random: () => number;
  element?: "Neutral" | "Shadow";
  result: EffectSimulationResult;
  activeSeconds: number;
  stackSeconds: number;
}

interface ScheduledPacket {
  time: number;
  order: number;
  component: ScheduledComponent;
  generated?: boolean;
  sequence?: number;
  aceGainAllowed?: boolean;
  aceMultiplierSnapshot?: number;
}

function comparePackets(a: ScheduledPacket, b: ScheduledPacket) {
  return (
    a.time - b.time ||
    a.order - b.order ||
    (a.sequence ?? 0) - (b.sequence ?? 0)
  );
}

/** Small binary heap for delayed packets; preserves chronological buff state. */
class PacketQueue {
  private packets: ScheduledPacket[] = [];
  get length() {
    return this.packets.length;
  }
  peek() {
    return this.packets[0];
  }
  push(packet: ScheduledPacket) {
    const data = this.packets;
    data.push(packet);
    let index = data.length - 1;
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (comparePackets(data[parent], data[index]) <= 0) break;
      [data[parent], data[index]] = [data[index], data[parent]];
      index = parent;
    }
  }
  pop() {
    const data = this.packets;
    const first = data[0];
    const last = data.pop()!;
    if (data.length > 0) {
      data[0] = last;
      let index = 0;
      while (index * 2 + 1 < data.length) {
        const left = index * 2 + 1;
        const right = left + 1;
        const child =
          right < data.length && comparePackets(data[right], data[left]) < 0
            ? right
            : left;
        if (comparePackets(data[index], data[child]) <= 0) break;
        [data[index], data[child]] = [data[child], data[index]];
        index = child;
      }
    }
    return first;
  }
}

export function simulateCombat(
  input: CombatSimulationInput,
): CombatSimulationResult {
  validNumber(input.duration, "duration", 0, 3600);
  validNumber(input.seed, "seed", 0, 0xffffffff);
  if (!Number.isInteger(input.seed)) throw new Error("seed must be an integer");
  validNumber(input.attackRate, "attackRate", 0, 100);
  validNumber(input.criticalChance, "criticalChance", 0, 100);
  validNumber(input.normal.nonCriticalHit, "nonCriticalHit");
  validNumber(input.normal.criticalHit, "criticalHit");
  validNumber(
    input.baseline.critDamageMultiplier,
    "baseline.critDamageMultiplier",
    EPS,
  );
  validNumber(input.baseline.atkMultiplier, "baseline.atkMultiplier", EPS);
  validNumber(
    input.baseline.elementEnhancePercent,
    "baseline.elementEnhancePercent",
    -99.999,
  );
  validNumber(
    input.baseline.finalDamageBonusPercent,
    "baseline.finalDamageBonusPercent",
    -99.999,
  );
  for (const [key, value] of Object.entries(input.baseline)) {
    if (value !== undefined)
      validNumber(
        value,
        `baseline.${key}`,
        key.endsWith("Multiplier") ? EPS : -99.999,
      );
  }
  const duration = input.duration;
  const warnings = new Set<string>();
  const components = new Map<string, ComponentSimulationResult>();
  const effects: EffectSimulationResult[] = [];
  const runtime: RuntimeEffect[] = [];
  const trace: SimulationTrace[] = [];
  const traceLimit = input.traceLimit ?? 1500;
  validNumber(traceLimit, "traceLimit", 0, 10000);
  let traceTruncated = false;
  const pushTrace = (item: SimulationTrace) => {
    if (trace.length < traceLimit) trace.push(item);
    else traceTruncated = true;
  };
  const boss = input.target.kind !== "normal";
  const statuses = new Set(
    (input.target.statuses ?? []).map((s) => s.toLowerCase()),
  );
  const poisoned = input.target.poisoned === true || statuses.has("poison");
  const hurtMindEligible =
    poisoned || ["bleed", "stun", "silence"].some((s) => statuses.has(s));
  let extraFinalCrit = 0;
  const seen = new Set<string>();

  for (const selection of input.effects) {
    if (!selection.enabled) continue;
    const rule = effectRule(selection.id);
    if (seen.has(selection.id)) {
      warnings.add(
        `${rule.label}: duplicate effect ignored; unique set effect never stacks with itself.`,
      );
      continue;
    }
    seen.add(selection.id);
    const result: EffectSimulationResult = {
      id: selection.id,
      label: rule.label,
      triggers: 0,
      uptime: 0,
      meanStacks: 0,
      peakStacks: 0,
      contributedDamage: 0,
      dps: 0,
      included: false,
    };
    effects.push(result);
    const exclude = (reason: string) => {
      result.excludedReason = reason;
      warnings.add(`${rule.label}: ${reason}`);
    };
    let coefficients: Record<string, number>;
    try {
      coefficients = effectCoefficients(selection);
    } catch (error) {
      exclude((error as Error).message);
      continue;
    }
    const chance = selection.chancePercent ?? rule.chancePercent;
    const cooldown = selection.cooldownSeconds ?? rule.cooldownSeconds;
    const lifetime = selection.durationSeconds ?? rule.durationSeconds;
    const cap = selection.maxStacks ?? rule.maxStacks;
    validNumber(cooldown, `${rule.id}.cooldownSeconds`, 0, 3600);
    validNumber(lifetime, `${rule.id}.durationSeconds`, 0, 3600);
    validNumber(cap, `${rule.id}.maxStacks`, 1, 1000);
    if (!Number.isInteger(cap))
      throw new Error(`${rule.id}.maxStacks must be an integer`);
    for (const [key, value] of Object.entries(coefficients))
      validNumber(value, `${rule.id}.${key}`, -10000, 10000);
    const manual = selection.manualIntervals !== undefined;
    if (manual) {
      let previousEnd = -Infinity;
      for (const interval of selection.manualIntervals!) {
        validNumber(interval.start, `${rule.id}.interval.start`, 0, duration);
        validNumber(interval.end, `${rule.id}.interval.end`, 0, duration);
        validNumber(interval.stacks, `${rule.id}.interval.stacks`, 0, cap);
        if (
          interval.start >= interval.end ||
          interval.start < previousEnd ||
          !Number.isInteger(interval.stacks)
        ) {
          throw new Error(
            `${rule.id}: manual intervals must be ordered, non-overlapping, integer stacks and start < end`,
          );
        }
        previousEnd = interval.end;
      }
    }
    if (!manual && chance === null) {
      exclude(
        "select proc chance explicitly; paired client values have unresolved context",
      );
      continue;
    }
    if (chance !== null)
      validNumber(chance, `${rule.id}.chancePercent`, 0, 100);
    if (!manual && cooldown > 0 && !selection.cooldownStarts) {
      exclude(
        "select whether internal cooldown starts at trigger or buff expiry",
      );
      continue;
    }
    if (
      !manual &&
      cap > 1 &&
      selection.id !== "tiger" &&
      !selection.stackExpiry
    ) {
      exclude("select shared refresh or individual stack expiry");
      continue;
    }
    if (
      (selection.id === "ultraman" || selection.id === "tenma") &&
      !input.bossStacking
    ) {
      exclude("select boss damage bucket / stacking scenario");
      continue;
    }
    if (selection.id === "flash" && !selection.flashDamageBucket) {
      exclude(
        "select Flash damage bucket; +84% is not proved to be an independent multiplier",
      );
      continue;
    }
    if (selection.id === "faceworm") {
      if (selection.weaponRefine !== undefined)
        validNumber(selection.weaponRefine, "weaponRefine", 0, 100);
      const coefficient = facewormCoefficient(selection, poisoned);
      if (coefficient === null) {
        exclude(
          "select refine cap interpretation or supply measured extra-hit coefficient",
        );
        continue;
      }
      validNumber(coefficient, "facewormCoefficient", 0, 10);
      if (selection.includeStaticStats === true)
        extraFinalCrit += coefficients.finalCritPercent;
      if (selection.includeStaticStats === undefined)
        warnings.add(
          `${rule.label}: Final Crit +25% not added; specify whether it is already in input stats.`,
        );
    }
    if (
      (selection.id === "cat-bell" || selection.id === "greed") &&
      selection.includeStaticStats !== true
    ) {
      result.excludedReason =
        "static bonus not added; already included or not explicitly requested";
      if (selection.includeStaticStats === undefined)
        warnings.add(
          `${rule.label}: specify whether static bonus is already in input stats to avoid double counting.`,
        );
      continue;
    }
    if (
      selection.id === "tenma" &&
      !selection.tenmaElement &&
      input.baseline.elementEnhancePercent ===
        (input.baseline.shadowEnhancePercent ?? 0)
    ) {
      exclude("Neutral/Shadow are equal; select the observed stronger element");
      continue;
    }
    for (const categories of [
      selection.eligibleCategories,
      selection.affectedCategories,
    ]) {
      if (categories?.some((category) => !CATEGORY_SET.has(category)))
        throw new Error(`Unknown combat category in ${rule.id}`);
    }
    if (
      !selection.activationOrder &&
      !STATIC_IDS.has(selection.id) &&
      !manual
    ) {
      warnings.add(
        "Proc effects use after-hit activation in this scenario; triggering-hit behaviour is not server-verified.",
      );
    }
    result.included = true;
    runtime.push({
      selection,
      rule,
      coefficients,
      chance: chance ?? 0,
      duration: lifetime,
      cooldown,
      cap,
      expiries: [],
      stacks: STATIC_IDS.has(selection.id) && !manual ? 1 : 0,
      availableAt: 0,
      random: seededRandom(streamSeed(input.seed, selection.id)),
      result,
      element:
        selection.tenmaElement ??
        (selection.id === "tenma"
          ? input.baseline.elementEnhancePercent >
            (input.baseline.shadowEnhancePercent ?? 0)
            ? "Neutral"
            : "Shadow"
          : undefined),
      activeSeconds: 0,
      stackSeconds: 0,
    });
  }
  // Stable source order makes incremental buff attribution deterministic.
  runtime.sort((a, b) => a.rule.id.localeCompare(b.rule.id));
  const critChance = Math.min(100, input.criticalChance + extraFinalCrit);
  const schedules: ScheduledComponent[] = [
    {
      id: "normal",
      label: "Normal attack",
      category: "normal",
      hit: input.normal.nonCriticalHit,
      criticalHit: input.normal.criticalHit,
      critChance,
      rate: input.attackRate,
      element: input.normal.element,
      applyDynamicEffects: input.normal.applyDynamicEffects ?? true,
    },
    ...(input.components ?? []).map((component) => ({
      applyDynamicEffects: false,
      ...component,
    })),
  ];
  const ace = input.aceTamer ? new AceTamerClock(input.aceTamer) : undefined;
  if (schedules.length > 64)
    throw new Error("Too many combat components (maximum 64)");
  const scheduleIds = new Set<string>();
  const packets: ScheduledPacket[] = [];
  for (const [order, component] of schedules.entries()) {
    if (
      !component.id ||
      scheduleIds.has(component.id) ||
      component.id.startsWith("effect:")
    )
      throw new Error(
        "Component IDs must be unique and cannot start with effect:",
      );
    scheduleIds.add(component.id);
    if (!CATEGORY_SET.has(component.category))
      throw new Error(`Unknown category ${component.category}`);
    validNumber(component.hit, `${component.id}.hit`);
    if (component.ace) {
      if (
        !ace ||
        !["bird", "wolf"].includes(component.category) ||
        typeof component.ace.gainStack !== "boolean"
      )
        throw Error(
          `${component.id}: Ace needs an explicit scenario and beast component`,
        );
      if (component.ace.consumeAll) {
        validNumber(
          component.ace.consumeAll.hitSpacingSeconds,
          `${component.id}.ace.hitSpacingSeconds`,
          0,
          60,
        );
        if (component.rate !== 0 || component.times !== undefined)
          throw Error(
            `${component.id}: Ace consumption requires a triggered activation`,
          );
      }
    }
    if (component.criticalHit !== undefined)
      validNumber(component.criticalHit, `${component.id}.criticalHit`);
    validNumber(
      component.critChance ?? 0,
      `${component.id}.critChance`,
      0,
      100,
    );
    if (!component.triggeredBy)
      validNumber(component.rate, `${component.id}.rate`, 0, 100);
    validNumber(component.startAt ?? 0, `${component.id}.startAt`, 0, 3600);
    components.set(component.id, {
      id: component.id,
      label: component.label,
      category: component.category,
      hits: 0,
      criticalHits: 0,
      damage: 0,
      unbuffedDamage: 0,
      dps: 0,
    });
    if (component.triggeredBy) {
      const proc = component.triggeredBy;
      if (proc.categories.some((category) => !CATEGORY_SET.has(category)))
        throw new Error(`Unknown trigger category in ${component.id}`);
      if (
        proc.sourceIds?.some(
          (sourceId) => typeof sourceId !== "string" || !sourceId,
        )
      )
        throw new Error(`Invalid trigger source ID in ${component.id}`);
      if (
        proc.afterFailureOf !== undefined &&
        (typeof proc.afterFailureOf !== "string" || !proc.afterFailureOf)
      )
        throw new Error(`Invalid afterFailureOf in ${component.id}`);
      if (
        proc.failureMode !== undefined &&
        (proc.afterFailureOf === undefined ||
          !["failed-roll", "not-triggered"].includes(proc.failureMode))
      )
        throw new Error(`Invalid failureMode in ${component.id}`);
      validNumber(
        proc.chancePercent,
        `${component.id}.triggeredBy.chancePercent`,
        0,
        100,
      );
      validNumber(
        proc.cooldownSeconds ?? 0,
        `${component.id}.triggeredBy.cooldownSeconds`,
        0,
        3600,
      );
      validNumber(
        proc.delaySeconds ?? 0,
        `${component.id}.triggeredBy.delaySeconds`,
        0,
        3600,
      );
      if (component.times || component.rate > 0)
        warnings.add(
          `${component.label}: triggeredBy replaces the regular rate and explicit times in this scenario.`,
        );
      continue;
    }
    const times = component.times;
    if (times) {
      if (times.length + packets.length > MAX_PACKETS)
        throw new Error(`Simulation exceeds ${MAX_PACKETS} damage packets`);
      for (const time of times) {
        validNumber(time, `${component.id}.time`, 0, duration);
        if (time < duration) packets.push({ time, order, component });
      }
    } else if (component.rate > 0) {
      const count = Math.max(
        0,
        Math.ceil((duration - (component.startAt ?? 0)) * component.rate - EPS),
      );
      if (count + packets.length > MAX_PACKETS)
        throw new Error(`Simulation exceeds ${MAX_PACKETS} damage packets`);
      for (let index = 0; index < count; index++) {
        const time = (component.startAt ?? 0) + index / component.rate;
        if (time < duration) packets.push({ time, order, component });
      }
    }
  }
  packets.sort(comparePackets);
  const critRandom = new Map(
    schedules.map((c) => [
      c.id,
      seededRandom(streamSeed(input.seed, `crit:${c.id}`)),
    ]),
  );
  const triggeredComponents = schedules.flatMap((component, order) =>
    component.triggeredBy
      ? [
          {
            component,
            order,
            availableAt: 0,
            random: seededRandom(
              streamSeed(input.seed, `component-proc:${component.id}`),
            ),
          },
        ]
      : [],
  );
  // With no dependencies this retains the exact original evaluation order and
  // per-component RNG streams. Dependencies are evaluated before their children
  // even when the caller lists the child first; packet tie order stays unchanged.
  const triggeredById = new Map(
    triggeredComponents.map((source) => [source.component.id, source]),
  );
  const scheduleById = new Map(
    schedules.map((component, order) => [component.id, { component, order }]),
  );
  const choiceCandidateOwners = new Set<string>();
  const choicePools = new Map<
    string,
    {
      random: () => number;
      candidates: {
        component: ScheduledComponent;
        order: number;
        weight: number;
        cooldownSeconds: number;
        availableAt: number;
      }[];
    }
  >();
  for (const source of triggeredComponents) {
    const proc = source.component.triggeredBy!;
    const choice = proc.chooseOneReady;
    if (choice === undefined) continue;
    if (choice === null || typeof choice !== "object")
      throw Error(
        `${source.component.id}: invalid chooseOneReady configuration`,
      );
    if (
      choice.allUnavailable !== "skip" ||
      !Array.isArray(choice.candidates) ||
      choice.candidates.length < 1 ||
      choice.candidates.length > 16 ||
      source.component.hit !== 0 ||
      source.component.criticalHit !== undefined ||
      source.component.rate !== 0 ||
      source.component.times !== undefined ||
      (proc.cooldownSeconds ?? 0) !== 0
    )
      throw Error(
        `${source.component.id}: chooseOneReady needs a zero-damage controller, no shared cooldown,1–16 candidates and explicit skip policy`,
      );
    const candidates = choice.candidates.map((candidate) => {
      const target = scheduleById.get(candidate.componentId);
      if (
        !target ||
        candidate.componentId === "normal" ||
        target.component.triggeredBy ||
        target.component.rate !== 0 ||
        target.component.times !== undefined ||
        (target.component.startAt ?? 0) !== 0 ||
        choiceCandidateOwners.has(candidate.componentId)
      )
        throw Error(
          `${source.component.id}: choice candidate must be a unique, unscheduled component owned by one controller`,
        );
      validNumber(
        candidate.weight,
        `${source.component.id}.choice.weight`,
        Number.MIN_VALUE,
        1_000_000,
      );
      validNumber(
        candidate.cooldownSeconds,
        `${source.component.id}.choice.cooldownSeconds`,
        0,
        3600,
      );
      choiceCandidateOwners.add(candidate.componentId);
      return {
        ...target,
        weight: candidate.weight,
        cooldownSeconds: candidate.cooldownSeconds,
        availableAt: 0,
      };
    });
    // Candidate ordering is not a hidden weighting rule. Canonical order keeps
    // paired runs stable when a caller reorders identical candidate records.
    candidates.sort((a, b) => a.component.id.localeCompare(b.component.id));
    choicePools.set(source.component.id, {
      random: seededRandom(
        streamSeed(input.seed, `component-choice:${source.component.id}`),
      ),
      candidates,
    });
  }
  const procEvaluationOrder: typeof triggeredComponents = [];
  const visitedProcs = new Set<string>();
  const visitingProcs = new Set<string>();
  const visitProc = (source: (typeof triggeredComponents)[number]) => {
    const id = source.component.id;
    if (visitedProcs.has(id)) return;
    if (visitingProcs.has(id))
      throw new Error(`Cyclic triggeredBy dependency at ${id}`);
    visitingProcs.add(id);
    const parentId = source.component.triggeredBy!.afterFailureOf;
    if (parentId !== undefined) {
      const parent = triggeredById.get(parentId);
      if (!parent)
        throw new Error(
          `${id}.afterFailureOf must reference an existing triggered component: ${parentId}`,
        );
      visitProc(parent);
    }
    visitingProcs.delete(id);
    visitedProcs.add(id);
    procEvaluationOrder.push(source);
  };
  for (const source of triggeredComponents) visitProc(source);
  if (!input.resolveHit && runtime.length > 0) {
    warnings.add(
      "Measured-hit ratio model: cannot reconstruct flat damage/defence terms; provide an exact hit resolver for formula-based results.",
    );
  }
  if (schedules.some((c) => ["bird", "wolf", "extra"].includes(c.category))) {
    warnings.add(
      "Summon/extra damage is separately scheduled; default effects neither trigger from nor modify these categories until explicitly selected.",
    );
  }
  const targetDebuffs = input.targetDebuffs?.length
    ? new TargetDebuffClock(input.targetDebuffs, scheduleIds)
    : undefined;
  if (input.targetDebuffs && !Array.isArray(input.targetDebuffs))
    throw Error("targetDebuffs must be an explicit array");
  if (
    input.targetDebuffs?.some((d) => d.finalPhysicalReductionPointsPerStack) &&
    !input.resolveHit
  )
    throw Error("Final P.DMG reduction debuffs require an exact hit resolver");
  const evaluate = (event: CombatEvent, modifiers: CombatModifiers) => {
    const baseHit = input.resolveHit
      ? input.resolveHit(event, modifiers)
      : resolveRatioHit(event, modifiers, input.baseline);
    const hit =
      baseHit *
      (event.beastMultiplier ?? 1) *
      (event.targetDebuffs?.physicalTakenMultiplier ?? 1);
    validNumber(hit, "resolved hit");
    return hit;
  };
  const active = () =>
    Object.fromEntries(
      runtime.filter((r) => r.stacks > 0).map((r) => [r.rule.id, r.stacks]),
    );
  const manualAt = (state: RuntimeEffect, time: number) =>
    state.selection.manualIntervals?.find(
      (interval) => interval.start <= time + EPS && interval.end > time + EPS,
    )?.stacks ?? 0;
  let now = 0;
  for (const state of runtime) {
    if (state.selection.manualIntervals) state.stacks = manualAt(state, 0);
    state.result.peakStacks = state.stacks;
  }
  const accumulate = (dt: number) => {
    for (const state of runtime) {
      if (state.stacks > 0) state.activeSeconds += dt;
      state.stackSeconds += state.stacks * dt;
    }
  };
  const advance = (time: number) => {
    while (now < time - EPS) {
      let boundary = time;
      for (const state of runtime) {
        for (const expiry of state.expiries)
          if (expiry > now + EPS) boundary = Math.min(boundary, expiry);
        for (const interval of state.selection.manualIntervals ?? []) {
          if (interval.start > now + EPS)
            boundary = Math.min(boundary, interval.start);
          if (interval.end > now + EPS)
            boundary = Math.min(boundary, interval.end);
        }
      }
      accumulate(boundary - now);
      now = boundary;
      for (const state of runtime) {
        const before = state.stacks;
        if (state.selection.manualIntervals)
          state.stacks = manualAt(state, now);
        else if (!STATIC_IDS.has(state.rule.id)) {
          state.expiries = state.expiries.filter(
            (expiry) => expiry > now + EPS,
          );
          state.stacks = state.expiries.length;
        }
        if (state.stacks !== before) {
          state.result.peakStacks = Math.max(
            state.result.peakStacks,
            state.stacks,
          );
          pushTrace({
            time: now,
            type: state.selection.manualIntervals ? "manual" : "expire",
            sourceId: state.rule.id,
            stacks: state.stacks,
          });
        }
      }
    }
  };

  function trigger(state: RuntimeEffect, event: CombatEvent) {
    if (
      state.selection.manualIntervals ||
      STATIC_IDS.has(state.rule.id) ||
      event.component.canTriggerEffects === false
    )
      return;
    if (
      !(state.selection.eligibleCategories ?? state.rule.categories).includes(
        event.category,
      )
    )
      return;
    if (event.baseHit <= 0 || state.availableAt > event.time + EPS) return;
    if (state.rule.id === "tenma" && !boss) return;
    if (state.rule.id === "golden-orb" && !event.critical) return;
    if (state.rule.id === "hurt-mind" && !hurtMindEligible) return;
    if (
      state.chance <= 0 ||
      (state.chance < 100 && state.random() >= state.chance / 100)
    )
      return;
    if (state.duration <= 0) return;
    const expiry = event.time + state.duration;
    if (state.rule.id === "tenma" && !state.selection.tenmaElement) {
      const mystic = runtime.find((r) => r.rule.id === "mystic");
      const neutral =
        input.baseline.elementEnhancePercent +
        (mystic
          ? mystic.stacks * mystic.coefficients.neutralEnhancePerStack
          : 0);
      state.element =
        neutral > (input.baseline.shadowEnhancePercent ?? 0)
          ? "Neutral"
          : "Shadow";
    }
    if (state.rule.id === "tiger")
      state.expiries = Array.from({ length: state.cap }, () => expiry);
    else if (state.selection.stackExpiry === "individual") {
      if (state.expiries.length < state.cap) state.expiries.push(expiry);
      // Scenario at cap: a new success replaces the earliest expiring stack.
      else {
        state.expiries.sort((a, b) => a - b);
        state.expiries[0] = expiry;
      }
    } else {
      const stacks = Math.min(state.cap, state.expiries.length + 1);
      state.expiries = Array.from({ length: stacks }, () => expiry);
    }
    state.stacks = state.expiries.length;
    state.availableAt =
      event.time +
      state.cooldown +
      (state.cooldown > 0 && state.selection.cooldownStarts === "expiry"
        ? state.duration
        : 0);
    state.result.triggers++;
    state.result.peakStacks = Math.max(state.result.peakStacks, state.stacks);
    pushTrace({
      time: event.time,
      type: "trigger",
      sourceId: state.rule.id,
      stacks: state.stacks,
    });
  }

  function addEffect(
    modifiers: CombatModifiers,
    state: RuntimeEffect,
    event: CombatEvent,
  ) {
    if (
      event.component.applyDynamicEffects === false ||
      state.stacks <= 0 ||
      !(state.selection.affectedCategories ?? ["normal", "skill"]).includes(
        event.category,
      )
    )
      return;
    const n = state.stacks;
    const c = state.coefficients;
    switch (state.rule.id) {
      case "tiger":
        modifiers.critDamageBonus += n * c.critDamageBonusPerStack;
        break;
      case "mystic":
        modifiers.neutralEnhance += n * c.neutralEnhancePerStack;
        break;
      case "vesper":
        modifiers.atkPercent += n * c.attackPercentPerStack;
        modifiers.finalDamageBonus += n * c.finalDamageBonusPerStack;
        break;
      case "golden-orb":
        modifiers.finalDamageBonus += c.finalDamageBonusPercent;
        break;
      case "hurt-mind":
        modifiers.finalDamageBonus += n * c.finalDamageBonusPerStack;
        break;
      case "cat-bell":
        if (input.target.race === "Brute")
          modifiers.raceDamagePercent += c.raceDamagePercent;
        break;
      case "greed":
        if (input.target.element === "Undead")
          modifiers.targetElementBonusPercent += c.targetElementDamagePercent;
        break;
      case "tenma":
        if (state.element === "Neutral")
          modifiers.neutralEnhance += c.elementEnhancePercent;
        if (state.element === "Shadow")
          modifiers.shadowEnhance += c.elementEnhancePercent;
      // Intentional fallthrough to the shared boss-bucket scenario.
      case "ultraman":
        if (!boss) break;
        if (input.bossStacking === "independent")
          modifiers.independentMultiplier *= 1 + c.bossDamagePercent / 100;
        else if (input.bossStacking === "highest")
          modifiers.bossDamagePercent = Math.max(
            modifiers.bossDamagePercent,
            c.bossDamagePercent,
          );
        else modifiers.bossDamagePercent += c.bossDamagePercent;
        break;
      case "flash":
        if (state.selection.flashDamageBucket === "independent")
          modifiers.independentMultiplier *= 1 + c.pveDamagePercent / 100;
        if (state.selection.flashDamageBucket === "boss-additive")
          modifiers.bossDamagePercent += c.pveDamagePercent;
        if (state.selection.flashDamageBucket === "final-damage")
          modifiers.finalDamageBonus += c.pveDamagePercent;
        break;
    }
  }

  const binDamage = Array.from({ length: Math.ceil(duration) }, () => 0);
  let totalDamage = 0;
  const recordDamage = (
    event: CombatEvent,
    hit: number,
    unbuffed: number,
    sourceId = event.sourceId,
    label?: string,
  ) => {
    let result = components.get(sourceId);
    if (!result) {
      result = {
        id: sourceId,
        label: label ?? sourceId,
        category: "extra",
        hits: 0,
        criticalHits: 0,
        damage: 0,
        unbuffedDamage: 0,
        dps: 0,
      };
      components.set(sourceId, result);
    }
    result.hits++;
    if (event.critical && sourceId === event.sourceId) result.criticalHits++;
    result.damage += hit;
    result.unbuffedDamage += unbuffed;
    totalDamage += hit;
    binDamage[Math.floor(event.time)] += hit;
    pushTrace({
      time: event.time,
      type: "hit",
      sourceId,
      damage: hit,
      critical: sourceId === event.sourceId ? event.critical : false,
      active: active(),
    });
  };
  const generatedPackets = new PacketQueue();
  let basePacketIndex = 0;
  let generatedCount = 0;
  while (basePacketIndex < packets.length || generatedPackets.length > 0) {
    const nextBase = packets[basePacketIndex];
    const nextGenerated = generatedPackets.peek();
    const packet =
      nextGenerated &&
      (!nextBase || comparePackets(nextGenerated, nextBase) <= 0)
        ? generatedPackets.pop()
        : packets[basePacketIndex++];
    advance(packet.time);
    const c = packet.component;
    const gainsAce =
      !!ace && !!c.ace?.gainStack && packet.aceGainAllowed !== false;
    if (gainsAce && ace!.scenario.gainTiming === "before-hit")
      ace!.gain(packet.time);
    const critical =
      c.criticalHit !== undefined &&
      (c.critChance ?? 0) > 0 &&
      ((c.critChance ?? 0) >= 100 ||
        critRandom.get(c.id)!() < (c.critChance ?? 0) / 100);
    const event: CombatEvent = {
      time: packet.time,
      sourceId: c.id,
      category: c.category,
      element: c.element,
      critical,
      baseHit: critical ? c.criticalHit! : c.hit,
      component: c,
      ...(targetDebuffs
        ? { targetDebuffs: targetDebuffs.snapshot(packet.time, c.category) }
        : {}),
      ...(ace && c.ace
        ? {
            beastMultiplier:
              packet.aceMultiplierSnapshot ?? ace.multiplier(packet.time),
          }
        : {}),
    };
    for (const state of runtime)
      if (state.selection.activationOrder === "before-hit")
        trigger(state, event);
    const modifiers = emptyCombatModifiers();
    const unbuffed = evaluate(event, modifiers);
    let hit = unbuffed;
    for (const state of runtime) {
      addEffect(modifiers, state, event);
      const next = evaluate(event, modifiers);
      state.result.contributedDamage += next - hit;
      hit = next;
    }
    recordDamage(event, hit, unbuffed);
    targetDebuffs?.afterHit(packet.time, c.id);
    if (gainsAce && ace!.scenario.gainTiming === "after-hit")
      ace!.gain(packet.time);
    const faceworm = runtime.find(
      (r) => r.rule.id === "faceworm" && r.stacks > 0,
    );
    if (
      faceworm &&
      c.category === "normal" &&
      c.element === "Neutral" &&
      critical &&
      hit > 0
    ) {
      const additional =
        hit * facewormCoefficient(faceworm.selection, poisoned)!;
      recordDamage(
        event,
        additional,
        0,
        "effect:faceworm",
        "Faceworm Queen additional hit",
      );
      faceworm.result.triggers++;
      faceworm.result.contributedDamage += additional;
    }
    // Extra card packets never trigger other effects without a separate explicit
    // measured component. This prevents an invented recursive proc chain.
    for (const state of runtime)
      if (state.selection.activationOrder !== "before-hit")
        trigger(state, event);
    // Generated summon packets can participate in explicitly configured card
    // effects, but never recursively generate another summon packet.
    if (
      !packet.generated &&
      (c.category === "normal" || c.category === "skill")
    ) {
      // Outcomes belong to one original packet, never to a generated hit or a
      // previous packet. A missing opportunity cannot be fabricated as a failed
      // roll, and a successful roll suppresses its child even if damage arrives
      // later or outside the simulation window.
      const procOutcomes = new Map<
        string,
        "ineligible" | "cooldown" | "failed-roll" | "succeeded"
      >();
      for (const source of procEvaluationOrder) {
        const proc = source.component.triggeredBy!;
        const id = source.component.id;
        procOutcomes.set(id, "ineligible");
        if (
          !proc.categories.includes(c.category) ||
          (proc.sourceIds && !proc.sourceIds.includes(c.id))
        )
          continue;
        if (proc.afterFailureOf !== undefined) {
          const parentOutcome = procOutcomes.get(proc.afterFailureOf);
          if (
            parentOutcome !== "failed-roll" &&
            !(
              proc.failureMode === "not-triggered" &&
              parentOutcome === "cooldown"
            )
          )
            continue;
        }
        if (source.availableAt > event.time + EPS) {
          procOutcomes.set(id, "cooldown");
          continue;
        }
        if (source.component.ace?.consumeAll && !ace?.stacks(event.time))
          continue;
        const choicePool = choicePools.get(id);
        const cooled = choicePool?.candidates.filter(
          (candidate) => candidate.availableAt <= event.time + EPS,
        );
        const ready = cooled?.filter(
          (candidate) =>
            !candidate.component.ace?.consumeAll || !!ace?.stacks(event.time),
        );
        if (choicePool && !ready?.length) {
          procOutcomes.set(id, cooled?.length ? "ineligible" : "cooldown");
          continue;
        }
        if (
          proc.chancePercent <= 0 ||
          (proc.chancePercent < 100 &&
            source.random() >= proc.chancePercent / 100)
        ) {
          procOutcomes.set(id, "failed-roll");
          continue;
        }
        procOutcomes.set(id, "succeeded");
        source.availableAt = event.time + (proc.cooldownSeconds ?? 0);
        let emitted: { component: ScheduledComponent; order: number } = source;
        if (choicePool && ready?.length) {
          const totalWeight = ready.reduce(
            (sum, candidate) => sum + candidate.weight,
            0,
          );
          let roll = choicePool.random() * totalWeight;
          let selected = ready.at(-1)!;
          for (const candidate of ready) {
            roll -= candidate.weight;
            if (roll < 0) {
              selected = candidate;
              break;
            }
          }
          selected.availableAt = event.time + selected.cooldownSeconds;
          emitted = selected;
        }
        const time = event.time + (proc.delaySeconds ?? 0);
        const consumed = emitted.component.ace?.consumeAll
          ? ace!.consume(event.time)
          : undefined;
        const hitCount = consumed?.stacks ?? 1;
        const spacing =
          emitted.component.ace?.consumeAll?.hitSpacingSeconds ?? 0;
        for (let index = 0; index < hitCount; index++) {
          const hitTime = time + index * spacing;
          if (hitTime >= duration || hitTime < (source.component.startAt ?? 0))
            continue;
          if (generatedCount + packets.length + 1 > MAX_PACKETS)
            throw new Error(`Simulation exceeds ${MAX_PACKETS} damage packets`);
          generatedCount++;
          generatedPackets.push({
            time: hitTime,
            order: emitted.order,
            component: emitted.component,
            generated: true,
            sequence: generatedCount,
            ...(consumed
              ? {
                  aceGainAllowed:
                    ace!.scenario.consumedHitGain === "per-hit" ||
                    (ace!.scenario.consumedHitGain === "once" && index === 0),
                  ...(ace!.scenario.consumedHitBonus === "snapshot"
                    ? { aceMultiplierSnapshot: consumed.multiplier }
                    : {}),
                }
              : {}),
          });
        }
      }
    }
  }
  advance(duration);
  for (const state of runtime) {
    state.result.uptime = duration > 0 ? state.activeSeconds / duration : 0;
    state.result.meanStacks = duration > 0 ? state.stackSeconds / duration : 0;
    state.result.dps =
      duration > 0 ? state.result.contributedDamage / duration : 0;
  }
  for (const component of components.values())
    component.dps = duration > 0 ? component.damage / duration : 0;
  let cumulativeDamage = 0;
  const curve = binDamage.map((damage, index) => {
    cumulativeDamage += damage;
    const width = Math.min(1, duration - index);
    return {
      time: index + width,
      damage,
      dps: width > 0 ? damage / width : 0,
      cumulativeDamage,
    };
  });
  return {
    duration,
    seed: input.seed,
    totalDamage,
    dps: duration > 0 ? totalDamage / duration : 0,
    components: [...components.values()],
    effects,
    trace,
    traceTruncated,
    curve,
    warnings: [...warnings],
    attributionOrder: runtime.map((r) => r.rule.id),
    assumptions: [
      "Single stationary PvE target; base stats and statuses stay fixed except explicitly declared target debuffs. Timeline is [0, duration). First regular damage packet is at t=0.",
      "Each scheduled event is one damage packet and one independent eligible proc roll. Multi-hit casts require explicitly measured packet timing.",
      "Components have independently scheduled rates; this model does not infer cast lockout or cancel normal attacks during casts.",
      "Normal/Precision regular rates are time-averaged packet cadence unless exact measured timings are supplied; they are not a verified animation/cast schedule.",
      "triggeredBy defaults to one independent seeded roll per eligible base normal/skill packet, optionally intersected with sourceIds. Zero/missing measured hit values do not remove proc opportunities; misses are not inferred. Its cooldown begins at that packet; delayed generated hits cannot recursively generate summons.",
      "An explicit triggeredBy.afterFailureOf dependency uses that parent's outcome on the same base packet: failed-roll is the default, while not-triggered additionally permits a matching parent blocked by its own cooldown. Filter/dependency ineligibility is never a failed roll. A successful roll suppresses children even when its delayed hit falls outside the window. Dependencies do not infer any game skill or server cooldown rule.",
      "Explicit chooseOneReady controllers emit at most one candidate after a successful gate, using caller-specified weights among candidates whose separate cooldown has expired. Only the chosen candidate enters cooldown, starting at the trigger event. All-unavailable skip is an explicit scenario policy; there is no inferred equal probability, shared cooldown, game skill mapping or recursive generated proc.",
      "At the individual-stack cap a success replaces the earliest-expiring stack. This is an explicit scenario, not server validation.",
      "No cooldown is applied where the tooltip states none unless a measured cooldown override is supplied; hidden server cooldowns remain unverified.",
      "Faceworm inherits a fraction of the eligible buffed normal Neutral critical hit; extra-hit buffs/proc chains are not applied a second time.",
      "Damage contributions use ordered incremental attribution. Component damage already contains these bonuses; never sum both tables.",
      ...(ace
        ? [
            "Ace is an explicit beast-only scenario: zero initial stacks, declared expiry/gain timing/consumed-hit rules. Boomerang snapshots and consumes at trigger time; generated packet order follows component order, not a verified server queue.",
          ]
        : []),
      ...(targetDebuffs
        ? [
            "Target debuffs start at zero and gain after their matching hit. Declared taken-percent stacks are additive; reduction points are passed to the exact resolver. Category eligibility, expiry and packet order are explicit scenarios, not server validation.",
          ]
        : []),
    ],
    ...(ace
      ? {
          aceTamer: {
            peakStacks: ace.peakStacks,
            endStacks: ace.stacks(duration),
            gained: ace.gained,
            consumed: ace.consumed,
          },
        }
      : {}),
    ...(targetDebuffs
      ? { targetDebuffs: targetDebuffs.summary(duration) }
      : {}),
  };
}

export interface CombatSimulationSpread {
  runs: number;
  meanDps: number;
  medianDps: number;
  p05Dps: number;
  p95Dps: number;
  minDps: number;
  maxDps: number;
  standardDeviation: number;
  effectMeans: {
    id: EffectId;
    uptime: number;
    meanStacks: number;
    triggers: number;
    dps: number;
  }[];
  firstRun: CombatSimulationResult;
  warnings: string[];
}

export function simulateCombatSpread(
  input: CombatSimulationInput,
  runs = 20,
): CombatSimulationSpread {
  validNumber(runs, "runs", 1, 200);
  if (!Number.isInteger(runs)) throw new Error("runs must be an integer");
  validNumber(input.seed, "seed", 0, 0xffffffff);
  if (!Number.isInteger(input.seed)) throw new Error("seed must be an integer");
  const results = Array.from({ length: runs }, (_, index) =>
    simulateCombat({
      ...input,
      seed: (input.seed + Math.imul(index, 2654435761)) >>> 0,
      traceLimit: index === 0 ? input.traceLimit : 0,
    }),
  );
  const values = results.map((r) => r.dps).sort((a, b) => a - b);
  const meanDps = values.reduce((sum, value) => sum + value, 0) / runs;
  const percentile = (p: number) => {
    const position = (runs - 1) * p;
    const lower = Math.floor(position);
    return (
      values[lower] +
      (values[Math.ceil(position)] - values[lower]) * (position - lower)
    );
  };
  return {
    runs,
    meanDps,
    medianDps: percentile(0.5),
    p05Dps: percentile(0.05),
    p95Dps: percentile(0.95),
    minDps: values[0],
    maxDps: values.at(-1)!,
    standardDeviation: Math.sqrt(
      values.reduce((sum, value) => sum + (value - meanDps) ** 2, 0) / runs,
    ),
    effectMeans: results[0].effects.map((effect) => {
      const entries = results.map((result) =>
        result.effects.find((entry) => entry.id === effect.id)!,
      );
      const mean = (key: "uptime" | "meanStacks" | "triggers" | "dps") =>
        entries.reduce((sum, entry) => sum + entry[key], 0) / runs;
      return {
        id: effect.id,
        uptime: mean("uptime"),
        meanStacks: mean("meanStacks"),
        triggers: mean("triggers"),
        dps: mean("dps"),
      };
    }),
    firstRun: results[0],
    warnings: [...new Set(results.flatMap((result) => result.warnings))],
  };
}
