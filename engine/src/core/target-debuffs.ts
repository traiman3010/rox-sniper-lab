import type { CombatCategory } from "./effect-rules";

/** Explicit one-target scenario; this is not a recovered server buff evaluator. */
export interface TargetDebuffDefinition {
  id: string;
  triggerSourceIds: string[];
  affectedCategories: CombatCategory[];
  durationSeconds: number;
  maxStacks: number;
  expiry: "refresh-all" | "individual";
  physicalTakenPercentPerStack?: number;
  finalPhysicalReductionPointsPerStack?: number;
}
export interface TargetDebuffSnapshot {
  /** The timeline applies this once, after the exact hit resolver. */
  physicalTakenMultiplier: number;
  /** The exact resolver must add these points to its Final P.DMG factor. */
  finalPhysicalReductionPoints: number;
}
const categories = new Set(["normal", "skill", "bird", "wolf", "extra"]);
const finite = (n: number, min: number, max: number) =>
  Number.isFinite(n) && n >= min && n <= max;

export class TargetDebuffClock {
  private states: {
    definition: TargetDebuffDefinition;
    expiries: number[];
    gained: number;
    peak: number;
  }[];
  constructor(definitions: TargetDebuffDefinition[], sourceIds: Set<string>) {
    const ids = new Set<string>();
    if (!Array.isArray(definitions) || definitions.length > 16)
      throw Error("At most16 target debuffs are supported");
    this.states = definitions.map((definition) => {
      if (
        !definition.id ||
        definition.id.length > 128 ||
        ids.has(definition.id) ||
        !Array.isArray(definition.triggerSourceIds) ||
        !definition.triggerSourceIds.length ||
        definition.triggerSourceIds.length > 64 ||
        new Set(definition.triggerSourceIds).size !==
          definition.triggerSourceIds.length ||
        definition.triggerSourceIds.some((id) => !sourceIds.has(id)) ||
        !Array.isArray(definition.affectedCategories) ||
        !definition.affectedCategories.length ||
        new Set(definition.affectedCategories).size !==
          definition.affectedCategories.length ||
        definition.affectedCategories.some((c) => !categories.has(c)) ||
        !finite(definition.durationSeconds, 1e-6, 3600) ||
        !Number.isInteger(definition.maxStacks) ||
        !finite(definition.maxStacks, 1, 32) ||
        !["refresh-all", "individual"].includes(definition.expiry) ||
        !finite(definition.physicalTakenPercentPerStack ?? 0, 0, 1000) ||
        !finite(
          definition.finalPhysicalReductionPointsPerStack ?? 0,
          0,
          1000,
        ) ||
        !(
          definition.physicalTakenPercentPerStack ||
          definition.finalPhysicalReductionPointsPerStack
        )
      )
        throw Error(`Invalid explicit target debuff ${definition.id}`);
      ids.add(definition.id);
      return {
        definition: structuredClone(definition),
        expiries: [],
        gained: 0,
        peak: 0,
      };
    });
  }
  private expire(time: number) {
    for (const state of this.states)
      state.expiries = state.expiries.filter((t) => t > time + 1e-9);
  }
  snapshot(time: number, category: CombatCategory): TargetDebuffSnapshot {
    this.expire(time);
    let taken = 0,
      reduction = 0;
    for (const { definition, expiries } of this.states) {
      if (!definition.affectedCategories.includes(category)) continue;
      taken += expiries.length * (definition.physicalTakenPercentPerStack ?? 0);
      reduction +=
        expiries.length *
        (definition.finalPhysicalReductionPointsPerStack ?? 0);
    }
    return {
      physicalTakenMultiplier: 1 + taken / 100,
      finalPhysicalReductionPoints: reduction,
    };
  }
  /** Gain once after each matching damage packet; never recursively emits a hit. */
  afterHit(time: number, sourceId: string) {
    this.expire(time);
    for (const state of this.states) {
      const { definition } = state;
      if (!definition.triggerSourceIds.includes(sourceId)) continue;
      if (definition.expiry === "refresh-all")
        state.expiries = Array(
          Math.min(state.expiries.length + 1, definition.maxStacks),
        ).fill(time + definition.durationSeconds);
      else {
        if (state.expiries.length >= definition.maxStacks)
          state.expiries.shift();
        state.expiries.push(time + definition.durationSeconds);
      }
      state.gained++;
      state.peak = Math.max(state.peak, state.expiries.length);
    }
  }
  summary(time: number) {
    this.expire(time);
    return this.states.map(({ definition, expiries, gained, peak }) => ({
      id: definition.id,
      endStacks: expiries.length,
      peakStacks: peak,
      gained,
    }));
  }
}
