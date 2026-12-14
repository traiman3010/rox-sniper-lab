import {
  simulateCombat,
  type CombatSimulationInput,
  type CombatSimulationResult,
  type ComponentSimulationResult,
  type SimulationTarget,
} from "./combat-simulation";
import type { CombatCategory } from "./effect-rules";

export const DEFAULT_COMPARISON_SECONDS = 60;
export const DEFAULT_COMPARISON_PAIRS = 32;

/** These keys are caller-supplied provenance, not a claim of server verification. */
export interface CombatComparisonContext {
  /** Canonical owned UID, or a stable hypothetical:<name> identity for calculator-only builds. */
  characterUid: string;
  sourceSnapshotKey: string;
  modelRevision: string;
  /** Include target identity/defence, HP assumptions and rotation policy in this key. */
  scenarioKey: string;
  /** Explicit expected scope, including applicable channels not implemented yet. */
  channels: { kind: "component" | "effect"; id: string; label: string }[];
}

export interface CombatChannelEvidence {
  kind: "component" | "effect";
  id: string;
  status: "modeled" | "measured" | "unresolved" | "not-applicable";
  /** Explain a missing formula/timing, measurement basis, or exclusion. */
  notes: string[];
}

export interface CombatComparisonBuild {
  label: string;
  input: Omit<CombatSimulationInput, "duration"> & { duration?: number };
  evidence: {
    characterUid: string;
    sourceSnapshotKey: string;
    modelRevision: string;
    scenarioKey: string;
    hitSemantics: "unbuffed-hit-inputs";
    channels: CombatChannelEvidence[];
    /** Model uncertainty is never estimated from random-seed variation. */
    modelUncertainties: string[];
  };
}

export interface CombatComparisonRequest {
  context: CombatComparisonContext;
  baseline: CombatComparisonBuild;
  candidate: CombatComparisonBuild;
  duration?: number;
  pairs?: number;
  /** Both simulations use this same seed per pair, regardless of input.seed. */
  seed?: number;
  /** Conservative event bound across BOTH builds and ALL requested pairs. */
  packetBudget?: number;
}

export interface CombatComparisonControl {
  cancelled?: () => boolean;
  onProgress?: (completedPairs: number, requestedPairs: number) => void;
  /** Runs between pairs, never in the middle of the existing synchronous engine. */
  yieldControl?: () => Promise<void>;
  yieldEveryPairs?: number;
}

export interface SampleDistribution {
  samples: number;
  mean: number;
  standardDeviation: number;
  p05: number;
  p95: number;
  min: number;
  max: number;
}

export interface CombatMetricDifference {
  baseline: number;
  candidate: number;
  absolute: number;
  diffPercent: number | null;
  baselineIndex: 100 | null;
  candidateIndex: number | null;
  zeroBaseline: boolean;
}

export interface CombatComponentComparison {
  id: string;
  label: string;
  category: CombatCategory;
  dps: CombatMetricDifference;
  meanDamage: CombatMetricDifference;
  meanHits: CombatMetricDifference;
  meanCriticalHits: CombatMetricDifference;
  baselineDamageSharePercent: number | null;
  candidateDamageSharePercent: number | null;
  /** Percentage points of TOTAL modeled DPS Diff, not this component's own Diff. */
  contributionToTotalDiffPercent: number | null;
}

export interface CombatComparisonResult {
  status: "completed" | "cancelled";
  duration: number;
  requestedPairs: number;
  completedPairs: number;
  seeds: number[];
  /** Complete only within caller-declared scope; this is not game validation. */
  coverage: {
    status: "complete-declared-scope" | "partial";
    baselineComplete: boolean;
    candidateComplete: boolean;
    issues: string[];
  };
  total: {
    dps: CombatMetricDifference;
    meanDamage: CombatMetricDifference;
    baselineDpsSpread: SampleDistribution;
    candidateDpsSpread: SampleDistribution;
    pairedDpsDifferenceSpread: SampleDistribution;
    /** Per-run ratios can differ from the headline ratio of means. */
    pairedDiffPercentSpread: SampleDistribution | null;
    zeroBaselinePairs: number;
  } | null;
  components: CombatComponentComparison[];
  /** Incremental effect attribution is already inside component/total damage. */
  effects: {
    id: string;
    label: string;
    attributedDps: CombatMetricDifference;
  }[];
  modelUncertainty: { quantified: false; notes: string[] };
  warnings: string[];
  assumptions: string[];
}

function boundedInteger(value: number, name: string, min: number, max: number) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
}

function token(value: string, name: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 1024)
    throw new Error(`${name} must be a non-empty provenance token`);
}

function channelKey(channel: { kind: string; id: string }) {
  return `${channel.kind}:${channel.id}`;
}

function targetKey(target: SimulationTarget) {
  return JSON.stringify({
    kind: target.kind,
    element: target.element,
    race: target.race ?? null,
    size: target.size ?? null,
    poisoned: target.poisoned ?? false,
    statuses: [
      ...new Set((target.statuses ?? []).map((s) => s.toLowerCase())),
    ].sort(),
  });
}

function difference(
  baseline: number,
  candidate: number,
): CombatMetricDifference {
  if (
    !Number.isFinite(baseline) ||
    !Number.isFinite(candidate) ||
    !Number.isFinite(candidate - baseline) ||
    (baseline > 0 && !Number.isFinite((candidate / baseline) * 100))
  )
    throw new Error("Comparison metric exceeds finite numeric bounds");
  return {
    baseline,
    candidate,
    absolute: candidate - baseline,
    diffPercent: baseline > 0 ? (candidate / baseline - 1) * 100 : null,
    baselineIndex: baseline > 0 ? 100 : null,
    candidateIndex: baseline > 0 ? (candidate / baseline) * 100 : null,
    zeroBaseline: baseline === 0,
  };
}

function distribution(samples: number[]): SampleDistribution {
  if (!samples.length || samples.some((value) => !Number.isFinite(value)))
    throw new Error("Combat comparison requires finite non-empty samples");
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value / samples.length, 0);
  const percentile = (p: number) => {
    const position = (sorted.length - 1) * p;
    const lower = Math.floor(position);
    return (
      sorted[lower] +
      (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower)
    );
  };
  return {
    samples: samples.length,
    mean,
    standardDeviation: Math.hypot(
      ...samples.map((value) => (value - mean) / Math.sqrt(samples.length)),
    ),
    p05: percentile(0.05),
    p95: percentile(0.95),
    min: sorted[0],
    max: sorted.at(-1)!,
  };
}

function eventBound(input: CombatComparisonBuild["input"], duration: number) {
  const cadence = (rate: number, startAt = 0) => {
    if (
      !Number.isFinite(rate) ||
      rate < 0 ||
      rate > 100 ||
      !Number.isFinite(startAt) ||
      startAt < 0 ||
      startAt > 3600
    )
      throw new Error("Invalid packet cadence in comparison input");
    return Math.max(0, Math.ceil((duration - startAt) * rate - 1e-9));
  };
  const normals = cadence(input.attackRate);
  const scheduled = (input.components ?? []).filter((c) => !c.triggeredBy);
  const baseCounts = new Map<string, number>([["normal", normals]]);
  for (const c of scheduled) {
    if ((c.times?.length ?? 0) > 250_000)
      throw new Error("Too many explicit packet timings");
    const count = c.times
      ? c.times.filter((time) => time < duration).length
      : cadence(c.rate, c.startAt);
    baseCounts.set(c.id, count);
  }
  let bound = [...baseCounts.values()].reduce((sum, count) => sum + count, 0);
  for (const c of input.components ?? []) {
    if (!c.triggeredBy || c.triggeredBy.chancePercent <= 0) continue;
    const proc = c.triggeredBy;
    for (const [id, count] of baseCounts) {
      const category =
        id === "normal"
          ? "normal"
          : scheduled.find((source) => source.id === id)!.category;
      if (
        proc.categories.includes(category) &&
        (!proc.sourceIds || proc.sourceIds.includes(id))
      )
        bound +=
          count *
          (input.aceTamer &&
          (c.ace?.consumeAll ||
            proc.chooseOneReady?.candidates.some(
              (pick) =>
                input.components?.find(
                  (component) => component.id === pick.componentId,
                )?.ace?.consumeAll,
            ))
            ? input.aceTamer.maxStacks
            : 1);
    }
  }
  if (input.effects.some((e) => e.enabled && e.id === "faceworm"))
    bound += normals;
  return bound;
}

function validateRequest(request: CombatComparisonRequest) {
  const { context } = request;
  for (const key of [
    "characterUid",
    "sourceSnapshotKey",
    "modelRevision",
    "scenarioKey",
  ] as const)
    token(context[key], `context.${key}`);
  if (
    !/^[1-9][0-9]*$/.test(context.characterUid) &&
    !/^hypothetical:[A-Za-z0-9._-]+$/.test(context.characterUid)
  )
    throw new Error(
      "characterUid must be a canonical decimal UID or hypothetical identity",
    );
  if (!Array.isArray(context.channels) || context.channels.length > 128)
    throw new Error("Declare at most 128 expected comparison channels");
  const expected = new Set<string>();
  for (const c of context.channels) {
    if (c.kind !== "component" && c.kind !== "effect")
      throw new Error("Invalid expected channel kind");
    token(c.id, "channel.id");
    token(c.label, "channel.label");
    if (expected.has(channelKey(c)))
      throw new Error("Duplicate expected channel");
    expected.add(channelKey(c));
  }
  if (!expected.has("component:normal"))
    throw new Error(
      "Declare the normal-attack channel even when its rate is zero",
    );
  const duration =
    request.duration ??
    request.baseline.input.duration ??
    request.candidate.input.duration ??
    DEFAULT_COMPARISON_SECONDS;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 3600)
    throw new Error(
      "Comparison duration must be greater than zero and at most 3600 seconds",
    );
  const pairs = request.pairs ?? DEFAULT_COMPARISON_PAIRS;
  boundedInteger(pairs, "pairs", 1, 200);
  const seed = request.seed ?? request.baseline.input.seed;
  boundedInteger(seed, "seed", 0, 0xffffffff);
  for (const build of [request.baseline, request.candidate]) {
    token(build.label, "build.label");
    for (const key of [
      "characterUid",
      "sourceSnapshotKey",
      "modelRevision",
      "scenarioKey",
    ] as const) {
      if (build.evidence[key] !== context[key])
        throw new Error(`${build.label}: stale or incomparable ${key}`);
    }
    if (build.evidence.hitSemantics !== "unbuffed-hit-inputs")
      throw new Error(
        `${build.label}: hit inputs must have unbuffed semantics`,
      );
    if (build.input.duration !== undefined && build.input.duration !== duration)
      throw new Error("Cannot compare different combat durations");
    if (
      !Array.isArray(build.evidence.channels) ||
      build.evidence.channels.length !== context.channels.length
    )
      throw new Error(`${build.label}: missing explicit channel evidence`);
    const evidence = new Map<string, CombatChannelEvidence>();
    for (const c of build.evidence.channels) {
      if (!expected.has(channelKey(c)) || evidence.has(channelKey(c)))
        throw new Error(
          `${build.label}: unexpected or duplicate channel evidence`,
        );
      if (
        !["modeled", "measured", "unresolved", "not-applicable"].includes(
          c.status,
        )
      )
        throw new Error(`${build.label}: invalid channel evidence status`);
      if (
        !Array.isArray(c.notes) ||
        c.notes.some((note) => typeof note !== "string")
      )
        throw new Error(`${build.label}: invalid channel notes`);
      if (
        (c.status === "unresolved" || c.status === "not-applicable") &&
        !c.notes.some((note) => note.trim())
      )
        throw new Error(
          `${build.label}: explain unresolved or not-applicable channels`,
        );
      evidence.set(channelKey(c), c);
    }
    if (
      !Array.isArray(build.evidence.modelUncertainties) ||
      build.evidence.modelUncertainties.some((note) => typeof note !== "string")
    )
      throw new Error(
        `${build.label}: declare model uncertainty notes explicitly`,
      );
    const actual = new Set(["component:normal"]);
    const active = new Set<string>();
    if (build.input.attackRate > 0) active.add("component:normal");
    for (const c of build.input.components ?? []) {
      const key = `component:${c.id}`;
      actual.add(key);
      if (
        c.triggeredBy
          ? c.triggeredBy.chancePercent > 0
          : c.times
            ? c.times.some((t) => t < duration)
            : c.rate > 0 && (c.startAt ?? 0) < duration
      )
        active.add(key);
    }
    for (const e of build.input.effects) {
      if (e.enabled) {
        actual.add(`effect:${e.id}`);
        active.add(`effect:${e.id}`);
      }
    }
    for (const key of actual) {
      if (!expected.has(key))
        throw new Error(
          `${build.label}: input channel ${key} has no declared evidence`,
        );
      if (active.has(key) && evidence.get(key)!.status === "not-applicable")
        throw new Error(
          `${build.label}: active channel ${key} cannot be not-applicable`,
        );
    }
    for (const [key, c] of evidence) {
      if (
        !actual.has(key) &&
        (c.status === "modeled" || c.status === "measured")
      )
        throw new Error(
          `${build.label}: declared modeled channel ${key} is absent from input`,
        );
    }
  }
  if (
    targetKey(request.baseline.input.target) !==
    targetKey(request.candidate.input.target)
  )
    throw new Error("Cannot compare different targets or target statuses");
  if (
    request.baseline.input.bossStacking !== request.candidate.input.bossStacking
  )
    throw new Error("Cannot compare different boss-stacking assumptions");
  const baselineCategories = new Map(
    (request.baseline.input.components ?? []).map((c) => [c.id, c.category]),
  );
  for (const c of request.candidate.input.components ?? []) {
    if (
      baselineCategories.has(c.id) &&
      baselineCategories.get(c.id) !== c.category
    )
      throw new Error(
        `Component ${c.id} changed semantic category between builds`,
      );
  }
  const budget = request.packetBudget ?? 2_000_000;
  boundedInteger(budget, "packetBudget", 1, 10_000_000);
  const packets =
    (eventBound(request.baseline.input, duration) +
      eventBound(request.candidate.input, duration)) *
    pairs;
  if (packets > budget)
    throw new Error(
      `Requested paired simulations exceed packet budget (${packets} > ${budget})`,
    );
  return { duration, pairs, seed };
}

interface RunSummary {
  dps: number;
  damage: number;
  components: Map<string, ComponentSimulationResult>;
  effects: Map<string, { id: string; label: string; dps: number }>;
}

function runSummary(result: CombatSimulationResult): RunSummary {
  if (!Number.isFinite(result.dps) || !Number.isFinite(result.totalDamage))
    throw new Error("Simulation produced non-finite damage totals");
  return {
    dps: result.dps,
    damage: result.totalDamage,
    components: new Map(result.components.map((c) => [c.id, c])),
    effects: new Map(result.effects.map((e) => [e.id, e])),
  };
}

function snapshotBuild(build: CombatComparisonBuild): CombatComparisonBuild {
  return {
    label: build.label,
    input: {
      ...structuredClone({ ...build.input, resolveHit: undefined }),
      // Resolver closures cannot be cloned; callers must keep them pure and
      // bound to the same immutable build snapshot as the evidence tokens.
      resolveHit: build.input.resolveHit,
    },
    evidence: structuredClone(build.evidence),
  };
}

/**
 * Compare caller-resolved full builds, never infer a Falcon formula or proc rule.
 * RNG quantiles are fight-to-fight variation, not formula error/confidence bounds.
 * Cancellation is cooperative between bounded synchronous simulations.
 */
export async function compareCombatBuilds(
  request: CombatComparisonRequest,
  control: CombatComparisonControl = {},
): Promise<CombatComparisonResult> {
  const { duration, pairs, seed } = validateRequest(request);
  // Freeze data at request time so edits made during cooperative yields cannot
  // silently change the builds halfway through a batch.
  request = {
    ...request,
    context: structuredClone(request.context),
    baseline: snapshotBuild(request.baseline),
    candidate: snapshotBuild(request.candidate),
  };
  const yieldEvery = control.yieldEveryPairs ?? 4;
  boundedInteger(yieldEvery, "yieldEveryPairs", 1, 200);
  const yieldControl =
    control.yieldControl ??
    (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  const runs: { baseline: RunSummary; candidate: RunSummary }[] = [];
  const seeds: number[] = [];
  const warnings = new Set<string>();
  const issues = new Set<string>();
  const assumptions = new Set<string>([
    "Headline DPS Diff is candidate mean DPS / baseline mean DPS - 1, over the same half-open combat duration; default duration is 60 seconds.",
    "Both builds use the same seed per pair and per-component/effect independent streams. Common draws align by draw ordinal, not wall-clock time when cadence, eligibility or cooldowns differ.",
    "Seed spread describes simulated fight-to-fight randomness only. It is not a formula-accuracy estimate or a confidence interval for model correctness.",
    "Complete coverage means complete within the explicit caller-declared channel scope, not recovered server formulas or verified real-game DPS.",
    "Effect attribution is ordered incremental damage already included in components and totals; never sum it into total damage again.",
    "No best/max-proc run is selected: the headline uses every completed paired run, including cold-start buff ramp-up.",
    "Custom hit resolvers must be pure and anchored to immutable source inputs; resolver closure state cannot be cloned or automatically verified.",
  ]);
  const complete = { baseline: true, candidate: true };
  for (const side of ["baseline", "candidate"] as const) {
    for (const c of request[side].evidence.channels) {
      if (c.status === "unresolved") {
        complete[side] = false;
        issues.add(
          `${request[side].label} / ${channelKey(c)}: ${c.notes.join("; ")}`,
        );
      }
    }
  }
  const modelNotes = new Set<string>();
  for (const side of ["baseline", "candidate"] as const) {
    for (const note of request[side].evidence.modelUncertainties)
      if (note.trim()) modelNotes.add(`${request[side].label}: ${note}`);
  }
  let cancelled = false;
  for (let index = 0; index < pairs; index++) {
    if (control.cancelled?.()) {
      cancelled = true;
      break;
    }
    const pairSeed = (seed + Math.imul(index, 2654435761)) >>> 0;
    const baseline = simulateCombat({
      ...request.baseline.input,
      duration,
      seed: pairSeed,
      traceLimit: 0,
    });
    if (control.cancelled?.()) {
      cancelled = true;
      break;
    }
    const candidate = simulateCombat({
      ...request.candidate.input,
      duration,
      seed: pairSeed,
      traceLimit: 0,
    });
    for (const [side, result] of [
      ["baseline", baseline],
      ["candidate", candidate],
    ] as const) {
      for (const warning of result.warnings)
        warnings.add(`${request[side].label}: ${warning}`);
      for (const assumption of result.assumptions) assumptions.add(assumption);
      for (const effect of result.effects) {
        if (!effect.included) {
          complete[side] = false;
          issues.add(
            `${request[side].label} / effect:${effect.id}: ${effect.excludedReason ?? "not included by engine"}`,
          );
        }
      }
    }
    runs.push({
      baseline: runSummary(baseline),
      candidate: runSummary(candidate),
    });
    seeds.push(pairSeed);
    control.onProgress?.(runs.length, pairs);
    if (control.cancelled?.()) {
      cancelled = true;
      break;
    }
    if ((index + 1) % yieldEvery === 0 && index + 1 < pairs)
      await yieldControl();
  }
  const result: CombatComparisonResult = {
    status: cancelled ? "cancelled" : "completed",
    duration,
    requestedPairs: pairs,
    completedPairs: runs.length,
    seeds,
    coverage: {
      status:
        complete.baseline && complete.candidate
          ? "complete-declared-scope"
          : "partial",
      baselineComplete: complete.baseline,
      candidateComplete: complete.candidate,
      issues: [...issues],
    },
    total: null,
    components: [],
    effects: [],
    modelUncertainty: { quantified: false, notes: [...modelNotes] },
    warnings: [...warnings],
    assumptions: [...assumptions],
  };
  if (!runs.length) return result;
  const mean = (read: (run: (typeof runs)[number]) => number) =>
    runs.reduce((sum, run) => sum + read(run) / runs.length, 0);
  const baselineDps = mean((r) => r.baseline.dps);
  const candidateDps = mean((r) => r.candidate.dps);
  const pairedPercents = runs
    .filter((r) => r.baseline.dps > 0)
    .map((r) => (r.candidate.dps / r.baseline.dps - 1) * 100);
  result.total = {
    dps: difference(baselineDps, candidateDps),
    meanDamage: difference(
      mean((r) => r.baseline.damage),
      mean((r) => r.candidate.damage),
    ),
    baselineDpsSpread: distribution(runs.map((r) => r.baseline.dps)),
    candidateDpsSpread: distribution(runs.map((r) => r.candidate.dps)),
    pairedDpsDifferenceSpread: distribution(
      runs.map((r) => r.candidate.dps - r.baseline.dps),
    ),
    pairedDiffPercentSpread: pairedPercents.length
      ? distribution(pairedPercents)
      : null,
    zeroBaselinePairs: runs.length - pairedPercents.length,
  };
  const componentIds = new Set(
    runs.flatMap((r) => [
      ...r.baseline.components.keys(),
      ...r.candidate.components.keys(),
    ]),
  );
  for (const id of [...componentIds].sort()) {
    const c = runs
      .flatMap((r) => [
        r.baseline.components.get(id),
        r.candidate.components.get(id),
      ])
      .find((c) => c !== undefined)!;
    const metric = (key: "dps" | "damage" | "hits" | "criticalHits") =>
      difference(
        mean((r) => r.baseline.components.get(id)?.[key] ?? 0),
        mean((r) => r.candidate.components.get(id)?.[key] ?? 0),
      );
    const dps = metric("dps");
    result.components.push({
      id,
      label: c.label,
      category: c.category,
      dps,
      meanDamage: metric("damage"),
      meanHits: metric("hits"),
      meanCriticalHits: metric("criticalHits"),
      baselineDamageSharePercent:
        baselineDps > 0 ? (dps.baseline / baselineDps) * 100 : null,
      candidateDamageSharePercent:
        candidateDps > 0 ? (dps.candidate / candidateDps) * 100 : null,
      contributionToTotalDiffPercent:
        baselineDps > 0 ? (dps.absolute / baselineDps) * 100 : null,
    });
  }
  const effectIds = new Set(
    runs.flatMap((r) => [
      ...r.baseline.effects.keys(),
      ...r.candidate.effects.keys(),
    ]),
  );
  for (const id of [...effectIds].sort()) {
    const effect =
      runs[0].baseline.effects.get(id) ?? runs[0].candidate.effects.get(id)!;
    result.effects.push({
      id,
      label: effect.label,
      attributedDps: difference(
        mean((r) => r.baseline.effects.get(id)?.dps ?? 0),
        mean((r) => r.candidate.effects.get(id)?.dps ?? 0),
      ),
    });
  }
  return result;
}
