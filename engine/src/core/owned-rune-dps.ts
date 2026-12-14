import type { Build, Catalog, Stats } from "./types";
import type {
  CapturedRune,
  CharacterPreset,
  CharacterReview,
} from "./character-profile";
import type { DivinityCatalog } from "./divinity-comparison";
import type { CharacterCombatScenario } from "./character-combat";
import {
  characterComparisonRequest,
  prepareCharacterCombatInput,
} from "./character-combat-comparison";
import {
  emptyCharacterStatChanges,
  projectCharacterStatChanges,
} from "./character-stat-delta";
import { createOwnedRuneStatModel } from "./owned-rune-stat-model";
import {
  OWNED_RUNE_SLOTS,
  searchOwnedRunes,
  type OwnedRuneLoadout,
  type OwnedRuneSearchProgress,
  type OwnedRuneSlot,
  type OwnedRuneUidTuple,
} from "./owned-rune-search";
import {
  simulateCombat,
  type CombatSimulationInput,
} from "./combat-simulation";

export interface OwnedRuneDpsOptions {
  pairs?: number;
  maxEvaluations?: number;
  packetBudget?: number;
  beamWidth?: number;
  topCount?: number;
  chunkSize?: number;
  exactEnumerationBudget?: number;
  maxGeneratedCandidates?: number;
  lockedSlots?: OwnedRuneSlot[];
}
export interface OwnedRuneDpsRequest {
  profile: CharacterReview;
  preset: CharacterPreset;
  catalog: Catalog;
  divinityCatalog: DivinityCatalog;
  scenario: CharacterCombatScenario;
  options?: OwnedRuneDpsOptions;
}
export interface OwnedRuneDpsRow {
  uids: OwnedRuneUidTuple;
  meanDps: number;
  baselineIndex: 100 | null;
  candidateIndex: number | null;
  diffPercent: number | null;
  stats: Stats;
  rawDelta: Record<number, number>;
  componentDps: {
    id: string;
    label: string;
    meanDps: number;
    meanHits: number;
  }[];
  /** Seed variation, never an estimate of formula accuracy. */
  spread: { min: number; max: number; standardDeviation: number };
}
export type OwnedRuneDpsProjection =
  | { supported: true; build: Build; rawDelta: Record<number, number> }
  | { supported: false; reason: string };
export interface OwnedRuneDpsControl {
  cancelled?: () => boolean;
  onProgress?: (progress: OwnedRuneSearchProgress) => void;
  yieldControl?: () => Promise<void>;
}
export type OwnedRuneDpsProgress = OwnedRuneSearchProgress;

const ELEMENTS = [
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
const RACES = [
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
const FLAT_IDS = new Set([5, 10, 301]);
const PRESERVE = {
  lightSkillCounts: true,
  labelCounts: true,
  setGroupCounts: true,
} as const;
const EPS = 1e-7;
const key = (uids: readonly string[]) => uids.join(",");
const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function integer(
  n: number | undefined,
  fallback: number,
  name: string,
  max: number,
) {
  const value = n ?? fallback;
  if (!Number.isSafeInteger(value) || value < 1 || value > max)
    throw Error(`${name} must be an integer from 1 to ${max}`);
  return value;
}
function canonicalRune(r: Readonly<CapturedRune>) {
  return JSON.stringify([
    r.uid,
    r.static_id,
    r.level,
    r.light,
    sorted(r.labels),
    sorted(r.deputyAttributeIds),
    (r.attributes ?? [])
      .map((a) => [a.attrId, a.rawValue, a.isPercentage])
      .sort((a, b) => Number(a[0]) - Number(b[0])),
  ]);
}
function traits(
  runes: readonly Readonly<CapturedRune>[],
  catalog: DivinityCatalog,
) {
  const values: string[] = [];
  for (const rune of runes) {
    const type = catalog.types.find((t) => t.id === rune.static_id);
    if (!type) throw Error(`Unknown Divinity type ${rune.static_id}`);
    for (const id of rune.labels) {
      const label = catalog.labels.find((l) => l.id === id);
      if (!label) throw Error(`Unknown Divinity label ${id}`);
      values.push(`label:${id}`, `set:${label.groupId}`);
    }
    if (rune.light) {
      const light = catalog.lights.find((l) => l.id === type.lightId);
      if (!light || light.skillId <= 0) throw Error("Unresolved active light");
      values.push(`light:${light.skillId}`);
    }
  }
  return values.sort().join(",");
}

/** Conservative count of base packets plus all eligible generated packets.
 * Chance/cooldown/failed-parent filtering can only reduce this bound. */
function packetBound(input: CombatSimulationInput) {
  const cadence = (rate: number, start = 0) => {
    if (
      !Number.isFinite(rate) ||
      rate < 0 ||
      rate > 100 ||
      !Number.isFinite(start) ||
      start < 0
    )
      throw Error("Invalid bounded DPS cadence");
    return Math.max(0, Math.ceil((60 - start) * rate - 1e-9));
  };
  const base = [
    { id: "normal", category: "normal", count: cadence(input.attackRate) },
  ];
  for (const c of input.components ?? []) {
    if (c.triggeredBy) continue;
    base.push({
      id: c.id,
      category: c.category,
      count: c.times
        ? c.times.filter((t) => t < 60).length
        : cadence(c.rate, c.startAt),
    });
  }
  let total = base.reduce((n, b) => n + b.count, 0);
  for (const c of input.components ?? []) {
    const proc = c.triggeredBy;
    if (!proc || proc.chancePercent <= 0) continue;
    const consume =
      c.ace?.consumeAll ||
      proc.chooseOneReady?.candidates.some(
        (p) =>
          input.components?.find((x) => x.id === p.componentId)?.ace
            ?.consumeAll,
      );
    for (const b of base)
      if (
        proc.categories.some((category) => category === b.category) &&
        (!proc.sourceIds || proc.sourceIds.includes(b.id))
      )
        total += b.count * (consume ? (input.aceTamer?.maxStacks ?? 1) : 1);
  }
  if (input.effects.some((e) => e.enabled && e.id === "faceworm"))
    total += base[0].count;
  if (!Number.isSafeInteger(total) || total < 1 || total > 250_000)
    throw Error("DPS packet bound exceeds one-run limit");
  return total;
}

/** Creates a strict owned-only scorer. Every supported complete tuple is scored
 * directly by the same total60s model and fixed seeds, never a crit shortlist.
 * This remains a conditional partial-DPS model, not a global game optimum. */
export function createOwnedRuneDpsModel(request: OwnedRuneDpsRequest) {
  // Inputs are copied once: cooperative worker yields cannot change the anchor.
  const p = freeze(structuredClone(request));
  const { profile, preset, catalog, divinityCatalog, scenario } = p;
  if (scenario.effectiveCritChance !== 100)
    throw Error(
      "Owned DPS search currently uses the approved normal100% critical scenario only",
    );
  if (divinityCatalog.baseline !== profile.catalogBaseline)
    throw Error("Divinity catalog baseline does not match the actual profile");
  if (profile.inventoryCounts.divinity !== profile.ownedRunes.length)
    throw Error("Captured Divinity count does not match retained records");
  const options = p.options ?? {};
  const pairs = integer(options.pairs, 4, "pairs", 32);
  const maxEvaluations = integer(
    options.maxEvaluations,
    128,
    "maxEvaluations",
    1024,
  );
  const packetBudget = integer(
    options.packetBudget,
    10_000_000,
    "packetBudget",
    10_000_000,
  );
  const beamWidth = integer(options.beamWidth, 32, "beamWidth", 64);
  const topCount = integer(options.topCount, 10, "topCount", 25);
  const chunkSize = integer(options.chunkSize, 4, "chunkSize", 8);
  const exactEnumerationBudget = integer(
    options.exactEnumerationBudget,
    maxEvaluations,
    "exactEnumerationBudget",
    1024,
  );
  const maxGeneratedCandidates = integer(
    options.maxGeneratedCandidates,
    Math.min(maxEvaluations * 16, 16_384),
    "maxGeneratedCandidates",
    16_384,
  );
  const prepared = characterComparisonRequest(
    profile,
    preset,
    catalog,
    scenario,
    emptyCharacterStatChanges(),
    pairs,
  );
  const seed = scenario.seed ?? 20261015;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw Error("seed must be uint32");
  const seeds = freeze(
    Array.from(
      { length: pairs },
      (_, i) => (seed + Math.imul(i, 2654435761)) >>> 0,
    ),
  );
  const perRunPacketBound = packetBound(
    prepared.request.baseline.input as CombatSimulationInput,
  );
  const requestedPacketBound = perRunPacketBound * pairs * maxEvaluations;
  if (requestedPacketBound > packetBudget)
    throw Error(
      `Requested owned DPS search exceeds packet budget (${requestedPacketBound} > ${packetBudget}); reduce pairs/evaluations/cadence`,
    );
  const ownedByUid = new Map(profile.ownedRunes.map((r) => [r.uid, r]));
  if (ownedByUid.size !== profile.ownedRunes.length)
    throw Error("Duplicate owned UID");
  if (
    profile.ownedRunes.some(
      (r) =>
        typeof r.uid !== "string" ||
        !/^[1-9]\d{0,19}$/.test(r.uid) ||
        BigInt(r.uid) > 18446744073709551615n,
    )
  )
    throw Error("Owned UID must be an exact positive uint64 string");
  const original = OWNED_RUNE_SLOTS.map((slot) => {
    const r = preset.runes.find((r) => r.slot === slot),
      owned = r && ownedByUid.get(r.uid);
    if (!r || !owned || canonicalRune(r) !== canonicalRune(owned))
      throw Error(
        `Baseline slot${slot} does not match the retained owned record`,
      );
    return r;
  });
  const baselineUids = original.map(
    (r) => r.uid,
  ) as unknown as OwnedRuneUidTuple;
  const baselineSelection = Object.fromEntries(
    OWNED_RUNE_SLOTS.map((slot, i) => [slot, baselineUids[i]]),
  ) as Record<OwnedRuneSlot, string>;
  const originalTraits = traits(original, divinityCatalog);
  // Counts are nonnegative. A piece containing more of a label/light than the
  // entire baseline can never participate in an exact-count legal tuple. This
  // is necessary-condition pruning only, without any damage/crit scoring.
  const availableLabels = new Map<number, number>(),
    availableLights = new Map<number, number>();
  for (const r of original) {
    for (const id of r.labels)
      availableLabels.set(id, (availableLabels.get(id) ?? 0) + 1);
    if (r.light) {
      const type = divinityCatalog.types.find((t) => t.id === r.static_id)!;
      const skill = divinityCatalog.lights.find(
        (l) => l.id === type.lightId,
      )!.skillId;
      availableLights.set(skill, (availableLights.get(skill) ?? 0) + 1);
    }
  }
  const excludedByNecessaryCondition: Record<string, number> = {};
  const searchOwned = profile.ownedRunes.filter((r) => {
    const type = divinityCatalog.types.find((t) => t.id === r.static_id);
    if (
      !type ||
      !OWNED_RUNE_SLOTS.some((slot) => slot === type.part) ||
      (r.part !== undefined && r.part !== type.part)
    )
      throw Error(`Unknown or mismatched owned part for UID ${r.uid}`);
    const old = original[type.part - 1],
      oldType = divinityCatalog.types.find((t) => t.id === old.static_id)!;
    let reason: string | null = null;
    if (r.level !== old.level || type.quality !== oldType.quality)
      reason = "per-slot-grade-level";
    const labels = new Map<number, number>();
    for (const id of r.labels) labels.set(id, (labels.get(id) ?? 0) + 1);
    if (
      !reason &&
      [...labels].some(([id, n]) => n > (availableLabels.get(id) ?? 0))
    )
      reason = "impossible-exact-label-counts";
    if (!reason && r.light) {
      const light = divinityCatalog.lights.find((l) => l.id === type.lightId);
      if (!light || light.skillId <= 0)
        throw Error(`Unresolved active light for UID ${r.uid}`);
      if (!availableLights.has(light.skillId))
        reason = "impossible-exact-light-counts";
    }
    if (reason)
      excludedByNecessaryCondition[reason] =
        (excludedByNecessaryCondition[reason] ?? 0) + 1;
    return !reason;
  });
  const arrowId = 146 + ELEMENTS.indexOf(scenario.attackElement);
  const sizeId = { Large: 120, Medium: 121, Small: 122 }[preset.size];
  const raceId = 100 + RACES.indexOf(scenario.target.race);
  const elementId = 110 + ELEMENTS.indexOf(scenario.target.element);
  const supportedIds = new Set([
    5,
    10,
    49,
    309,
    22,
    71,
    19,
    301,
    377,
    146,
    arrowId,
    sizeId,
    raceId,
    elementId,
  ]);
  const conditionalStatModel = createOwnedRuneStatModel(
    preset,
    divinityCatalog,
    catalog,
    scenario,
  );

  function project(
    runes: readonly Readonly<CapturedRune>[],
  ): OwnedRuneDpsProjection {
    if (runes.length !== 8 || new Set(runes.map((r) => r.uid)).size !== 8)
      return {
        supported: false,
        reason: "ต้องใช้ Divinity ที่มีจริงครบ8ช่องและ UID ไม่ซ้ำ",
      };
    for (let i = 0; i < 8; i++) {
      const r = runes[i],
        owned = ownedByUid.get(r.uid);
      if (!owned || canonicalRune(r) !== canonicalRune(owned))
        return {
          supported: false,
          reason:
            "UID หรือค่าของชิ้นไม่ตรงคลังที่อ่านไว้; ไม่ใช้ชิ้นสมมติเป็นของจริง",
        };
      if (
        divinityCatalog.types.find((t) => t.id === r.static_id)?.part !==
        i + 1
      )
        return { supported: false, reason: "ชนิด Divinity ไม่ตรงช่อง" };
    }
    if (traits(runes, divinityCatalog) !== originalTraits)
      return {
        supported: false,
        reason:
          "จำนวนแท็ก / กลุ่มเซต / สกิลแสงรัศมีเปลี่ยน: ยังไม่รองรับผลต่าง",
      };
    const projection = conditionalStatModel(runes);
    if (!projection.supported) return projection;
    const delta = projection.rawDelta;
    const unresolved = Object.keys(delta)
      .map(Number)
      .filter((id) => !supportedIds.has(id));
    if (unresolved.length)
      return {
        supported: false,
        reason: `ผลต่างที่ยังไม่มีสูตร DPS ครบ: ID ${unresolved.sort((a, b) => a - b).join(", ")}; ไม่ถือว่าไม่มีผล`,
      };
    for (const r of [...original, ...runes])
      for (const a of r.attributes ?? [])
        if (
          Math.abs(delta[a.attrId] ?? 0) > EPS &&
          a.isPercentage !== !FLAT_IDS.has(a.attrId)
        )
          return {
            supported: false,
            reason: `หน่วยค่าดิบสแตท ${a.attrId} ไม่ตรงโมเดล`,
          };
    let build: Build;
    try {
      build = projectCharacterStatChanges(preset, prepared.baseline, {
        ...emptyCharacterStatChanges(),
        flatDex: delta[5] ?? 0,
        dexPercentPoints: (delta[309] ?? 0) * 100,
        flatAtk: delta[10] ?? 0,
        atkPercentPoints: (delta[49] ?? 0) * 100,
        critDamagePoints: (delta[22] ?? 0) * 100,
        finalPhysicalBonusPoints: (delta[71] ?? 0) * 100,
        neutralEnhancePoints: (delta[146] ?? 0) * 100,
        sizeBonusPoints: (delta[sizeId] ?? 0) * 100,
      }).build;
      build.stats.finalDamageBonus += (delta[19] ?? 0) * 100;
      build.stats.physicalBonus += delta[301] ?? 0;
      build.stats.physicalBonusPercent += (delta[377] ?? 0) * 100;
      build.stats.bonusRace += (delta[raceId] ?? 0) * 100;
      build.stats.bonusElement += (delta[elementId] ?? 0) * 100;
      if (arrowId !== 146)
        build.stats.elementEnhance += (delta[arrowId] ?? 0) * 100;
      if (arrowId === 153) build.lab.shadowEnhance += (delta[153] ?? 0) * 100;
      if (Object.values(build.stats).some((n) => !Number.isFinite(n) || n < 0))
        throw Error("ผลต่างทำให้สแตทหลังเปลี่ยนอยู่นอกขอบเขต");
    } catch (error) {
      return {
        supported: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    return { supported: true, build, rawDelta: structuredClone(delta) };
  }
  const rows = new Map<string, OwnedRuneDpsRow>();
  const engineWarnings = new Set<string>(),
    engineAssumptions = new Set<string>();
  const work = {
    scoredLoadouts: 0,
    simulations: 0,
    packetUpperBoundConsumed: 0,
  };
  function evaluate(runes: readonly Readonly<CapturedRune>[]) {
    const projection = project(runes);
    if (!projection.supported) return projection;
    const uids = runes.map((r) => r.uid) as unknown as OwnedRuneUidTuple;
    const cached = rows.get(key(uids));
    if (cached)
      return { supported: true as const, row: structuredClone(cached) };
    if (work.scoredLoadouts >= maxEvaluations)
      throw Error("Owned DPS evaluation budget exhausted");
    const input = prepareCharacterCombatInput(
      projection.build,
      catalog,
      scenario,
      prepared.procCandidates,
    ).input;
    const bound = packetBound(input);
    if (bound > perRunPacketBound)
      throw Error("Candidate changed the bounded event structure");
    const samples: number[] = [];
    const components = new Map<
      string,
      { id: string; label: string; meanDps: number; meanHits: number }
    >();
    for (const seed of seeds) {
      if (work.packetUpperBoundConsumed + bound > packetBudget)
        throw Error("Owned DPS packet budget exhausted");
      const result = simulateCombat({
        ...input,
        duration: 60,
        seed,
        traceLimit: 0,
      });
      for (const warning of result.warnings) engineWarnings.add(warning);
      for (const assumption of result.assumptions)
        engineAssumptions.add(assumption);
      if (!Number.isFinite(result.dps) || result.dps < 0)
        throw Error("Nonfinite modeled total DPS");
      work.simulations++;
      work.packetUpperBoundConsumed += bound;
      samples.push(result.dps);
      for (const component of result.components) {
        const row = components.get(component.id) ?? {
          id: component.id,
          label: component.label,
          meanDps: 0,
          meanHits: 0,
        };
        row.meanDps += component.dps / pairs;
        row.meanHits += component.hits / pairs;
        components.set(component.id, row);
      }
    }
    const meanDps = samples.reduce((sum, n) => sum + n / pairs, 0);
    const row: OwnedRuneDpsRow = {
      uids: [...uids] as unknown as OwnedRuneUidTuple,
      meanDps,
      baselineIndex: null,
      candidateIndex: null,
      diffPercent: null,
      stats: structuredClone(projection.build.stats),
      rawDelta: projection.rawDelta,
      componentDps: [...components.values()].sort((a, b) =>
        a.id.localeCompare(b.id),
      ),
      spread: {
        min: Math.min(...samples),
        max: Math.max(...samples),
        standardDeviation: Math.hypot(
          ...samples.map((n) => (n - meanDps) / Math.sqrt(pairs)),
        ),
      },
    };
    rows.set(key(uids), row);
    work.scoredLoadouts++;
    return { supported: true as const, row: structuredClone(row) };
  }
  function resultRow(uids: readonly string[]) {
    const value = rows.get(key(uids));
    if (!value) return null;
    const baseline = rows.get(key(baselineUids));
    return {
      ...structuredClone(value),
      baselineIndex: baseline && baseline.meanDps > 0 ? (100 as const) : null,
      candidateIndex:
        baseline && baseline.meanDps > 0
          ? (value.meanDps / baseline.meanDps) * 100
          : null,
      diffPercent:
        baseline && baseline.meanDps > 0
          ? (value.meanDps / baseline.meanDps - 1) * 100
          : null,
    };
  }
  const assumptions = [
    "Every supported complete owned tuple is scored directly using mean total modeled DPS over60s and the same fixed seeds; no critical-hit shortlist or best-proc run is used.",
    "Ordinary arrows are100% critical as requested. Skill crit eligibility remains its own explicit scenario; noncritical skills never inherit Crit DMG merely because arrows crit.",
    "Changes to cadence, primary stats other thanDEX, HP/SP, crit chance, and every unsupported attribute are rejected, never silently held constant.",
    "Per-slot grade/level and exact label IDs, label skill levels, set-group counts and unlocked light-skill counts are preserved. Their unchanged contributions remain in the final panel; no permanent bonus is added again.",
    "Only the retained Large calibration is used. It is a conditional model; rounding, server buckets and missing damage channels are unverified.",
    "Exact enumeration establishes a result only for stated supported model scores and the fixed seed sample. Beam/budget-limited results are approximate; unsupported tuples prevent a global optimum claim.",
    "The inventory is the captured record count, not the later user-reported149pieces. No uncaptured item is synthesized or recommended.",
    "Random-seed spread is simulated variation, never formula error or evidence of real damage gain. No Enchant, equipment/card swap or effect-import optimization is performed here.",
  ];
  return {
    project,
    evaluate,
    resultRow,
    work,
    seeds,
    profile,
    searchOwned,
    preset,
    catalog,
    divinityCatalog,
    scenario,
    baselineUids,
    baselineSelection,
    options: {
      pairs,
      maxEvaluations,
      packetBudget,
      beamWidth,
      topCount,
      chunkSize,
      exactEnumerationBudget,
      maxGeneratedCandidates,
      lockedSlots: options.lockedSlots ?? [],
    },
    scope: {
      duration: 60 as const,
      metric: "mean-total-modeled-dps" as const,
      ownedOnly: true as const,
      capturedInventoryCount: profile.ownedRunes.length,
      searchInventoryCount: searchOwned.length,
      excludedByNecessaryCondition,
      normalCriticalChance: 100 as const,
      supportedChangedAttributeIds: [...supportedIds].sort((a, b) => a - b),
      perSlotGradeAndLevelHeld: true as const,
      preserve: PRESERVE,
      noEnchantOptimization: true as const,
      appliedToCharacter: false as const,
      perRunPacketBound,
      requestedPacketBound,
    },
    provenance: prepared.provenance,
    coverage: {
      status: "partial" as const,
      channels: structuredClone(prepared.request.baseline.evidence.channels),
      unresolved: prepared.unresolved,
    },
    warnings: [
      ...new Set(prepared.request.baseline.evidence.modelUncertainties),
    ],
    assumptions,
    readEngineWarnings: () => [...engineWarnings],
    readEngineAssumptions: () => [...engineAssumptions],
  };
}

export async function searchOwnedRuneDps(
  request: OwnedRuneDpsRequest,
  control: OwnedRuneDpsControl = {},
) {
  const model = createOwnedRuneDpsModel(request);
  const search = await searchOwnedRunes(
    {
      baseline: model.baselineSelection,
      owned: model.searchOwned,
      catalog: model.divinityCatalog,
      preserve: PRESERVE,
      ...model.options,
      isCancelled: control.cancelled,
      score: (loadout: OwnedRuneLoadout) => {
        const value = model.evaluate(loadout.runes);
        return value.supported
          ? value.row.meanDps
          : { unsupported: value.reason };
      },
    },
    control.onProgress,
    control.yieldControl,
  );
  return {
    search,
    baseline: model.resultRow(model.baselineUids),
    top: search.top.map((r) => model.resultRow(r.uids)!),
    scope: model.scope,
    provenance: model.provenance,
    scenario: model.scenario,
    seeds: model.seeds,
    coverage: model.coverage,
    assumptions: [
      ...new Set([...model.assumptions, ...model.readEngineAssumptions()]),
    ],
    warnings: [...new Set([...model.warnings, ...model.readEngineWarnings()])],
    work: { ...model.work },
  };
}
export type OwnedRuneDpsOutput = Awaited<ReturnType<typeof searchOwnedRuneDps>>;
