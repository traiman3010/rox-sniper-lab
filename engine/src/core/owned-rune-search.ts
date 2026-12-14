import type { CapturedRune } from "./character-profile";
import type { DivinityCatalog } from "./divinity-comparison";

export const OWNED_RUNE_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type OwnedRuneSlot = (typeof OWNED_RUNE_SLOTS)[number];
export type OwnedRuneSelection = Readonly<Record<OwnedRuneSlot, string>>;
export type OwnedRuneUidTuple = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
export type OwnedRuneSearchCatalog = Pick<
  DivinityCatalog,
  "types" | "labels" | "lights"
>;
export interface OwnedRuneLoadout {
  /** Tuple and rune order always correspond to slots 1 through 8. */
  readonly uids: OwnedRuneUidTuple;
  readonly selection: OwnedRuneSelection;
  readonly runes: readonly Readonly<CapturedRune>[];
}
export type OwnedRuneScore = number | null | { readonly unsupported: string };
export interface OwnedRuneSearchInput {
  readonly baseline: OwnedRuneSelection;
  readonly owned: readonly CapturedRune[];
  readonly catalog: OwnedRuneSearchCatalog;
  /** A lock retains the baseline's owned UID in that slot. */
  readonly lockedSlots?: readonly OwnedRuneSlot[];
  readonly preserve?: {
    readonly lightSkillCounts?: boolean;
    readonly labelCounts?: boolean;
    readonly setGroupCounts?: boolean;
  };
  /** Called only with a complete, owned, correctly slotted, in-scope loadout.
   * No stat or server formula is assumed by this module. Null is unknown, not 0. */
  readonly score: (loadout: OwnedRuneLoadout) => OwnedRuneScore;
  readonly maxEvaluations?: number;
  readonly exactEnumerationBudget?: number;
  readonly maxGeneratedCandidates?: number;
  readonly beamWidth?: number;
  /** At least this many results, including every tie at the cutoff score. */
  readonly topCount?: number;
  readonly chunkSize?: number;
  readonly isCancelled?: () => boolean;
}
export interface RankedOwnedRuneLoadout {
  readonly uids: OwnedRuneUidTuple;
  readonly selection: OwnedRuneSelection;
  readonly score: number;
}
export interface OwnedRuneSearchCounts {
  generated: number;
  distinctConsidered: number;
  evaluations: number;
  supported: number;
  unsupported: number;
  duplicateCompletions: number;
  filtered: number;
  filterReasons: Record<string, number>;
  unsupportedReasons: Record<string, number>;
}
export interface OwnedRuneSearchScope {
  readonly ownedOnly: true;
  readonly fullLoadoutScoring: true;
  readonly lockedSlots: readonly OwnedRuneSlot[];
  readonly preserve: {
    readonly lightSkillCounts: boolean;
    readonly labelCounts: boolean;
    readonly setGroupCounts: boolean;
  };
  readonly baselineLightSkillCounts: Readonly<Record<string, number>> | null;
  readonly baselineLabelCounts: Readonly<Record<string, number>> | null;
  readonly baselineSetGroupCounts: Readonly<Record<string, number>> | null;
  readonly description: string;
}
export interface OwnedRuneSearchProgress {
  readonly algorithm: "exact" | "beam";
  /** Legal Cartesian product after ownership/part/lock checks, before optional filters. */
  readonly cartesianProduct: bigint;
  readonly counts: Readonly<OwnedRuneSearchCounts>;
  readonly depth: number;
  readonly bestScore: number | null;
  readonly scope: OwnedRuneSearchScope;
}
export interface OwnedRuneSearchResult extends OwnedRuneSearchProgress {
  readonly status: "exact" | "approximate" | "incomplete";
  readonly termination:
    "completed" | "cancelled" | "evaluation-budget" | "generation-budget";
  readonly budgetExhausted: boolean;
  readonly exhaustive: boolean;
  /** Even an exhaustive search cannot establish an optimum over unknown scores. */
  readonly optimality:
    "within-supported-caller-scores-and-stated-scope" | "not-established";
  readonly top: readonly RankedOwnedRuneLoadout[];
  readonly baseline: {
    readonly uids: OwnedRuneUidTuple;
    readonly selection: OwnedRuneSelection;
    readonly score: number | null;
    readonly unsupportedReason: string | null;
    readonly evaluated: boolean;
  };
  readonly tiesAtCutoff: number;
  readonly limits: {
    readonly maxEvaluations: number;
    readonly exactEnumerationBudget: number;
    readonly maxGeneratedCandidates: number;
    readonly beamWidth: number;
    readonly topCount: number;
  };
}

type Cached =
  | { kind: "supported"; score: number }
  | { kind: "unsupported" | "filtered"; reason: string };
type StopReason = Exclude<OwnedRuneSearchResult["termination"], "completed">;
class SearchStopped extends Error {
  constructor(readonly reason: StopReason) {
    super(reason);
  }
}
const isUid = (uid: unknown): uid is string =>
  typeof uid === "string" &&
  /^[1-9]\d{0,19}$/.test(uid) &&
  BigInt(uid) <= 18446744073709551615n;
const tupleKey = (uids: readonly string[]) => uids.join(",");
function compareTuple(a: readonly string[], b: readonly string[]) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function limit(
  value: number | undefined,
  fallback: number,
  name: string,
  max: number,
) {
  const n = value ?? fallback;
  if (!Number.isSafeInteger(n) || n < 1 || n > max)
    throw Error(`${name} must be an integer from 1 to ${max}`);
  return n;
}
function increment(counts: Record<string, number>, key: string) {
  // A caller's reason can be any string, including ordinary Object keys.
  Object.defineProperty(counts, key, {
    value: (Object.hasOwn(counts, key) ? counts[key] : 0) + 1,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
function sameCounts(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
) {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => a[key] === b[key])
  );
}
function selection(uids: OwnedRuneUidTuple): OwnedRuneSelection {
  return freeze(
    Object.fromEntries(
      OWNED_RUNE_SLOTS.map((slot, i) => [slot, uids[i]]),
    ) as Record<OwnedRuneSlot, string>,
  );
}
function tuple(uids: readonly string[]): OwnedRuneUidTuple {
  return freeze([...uids]) as unknown as OwnedRuneUidTuple;
}

/** Incremental, formula-independent joint search. Consume one generator chunk,
 * then yield to the worker/event loop before requesting the next chunk.
 *
 * Beam mode ranks prefixes by full, baseline-completed loadouts. Filtered or
 * unsupported completions may be explored after supported ones, but never
 * appear in the ranked results. This heuristic can miss nonseparable optima;
 * only completed exact enumeration with no unknown scores establishes an
 * optimum, and only for the caller's scorer and the stated constraints. */
export function* createOwnedRuneSearch(
  input: OwnedRuneSearchInput,
): Generator<OwnedRuneSearchProgress, OwnedRuneSearchResult, void> {
  const maxEvaluations = limit(
    input.maxEvaluations,
    20_000,
    "maxEvaluations",
    1_000_000,
  );
  const exactEnumerationBudget = limit(
    input.exactEnumerationBudget,
    20_000,
    "exactEnumerationBudget",
    1_000_000,
  );
  const maxGeneratedCandidates = limit(
    input.maxGeneratedCandidates,
    Math.min(maxEvaluations * 8 + 1, 8_000_001),
    "maxGeneratedCandidates",
    8_000_001,
  );
  const beamWidth = limit(input.beamWidth, 32, "beamWidth", 256);
  const topCount = limit(input.topCount, 10, "topCount", 1_000);
  const chunkSize = limit(input.chunkSize, 128, "chunkSize", 10_000);
  const score = input.score;
  if (typeof score !== "function")
    throw Error("A full-loadout scorer is required");
  if (
    !Array.isArray(input.owned) ||
    input.owned.length < 8 ||
    input.owned.length > 4096
  )
    throw Error("Owned inventory must contain 8 to 4096 actual pieces");
  const baselineKeys = Object.keys(input.baseline ?? {});
  if (
    baselineKeys.length !== 8 ||
    baselineKeys.some(
      (slot) => !OWNED_RUNE_SLOTS.some((s) => String(s) === slot),
    )
  )
    throw Error("Baseline must contain exactly slots 1 through 8");
  const lockedSlots = [...(input.lockedSlots ?? [])];
  if (
    new Set(lockedSlots).size !== lockedSlots.length ||
    lockedSlots.some((s) => !OWNED_RUNE_SLOTS.includes(s))
  )
    throw Error("Invalid or repeated locked slot");
  lockedSlots.sort((a, b) => a - b);
  const types = new Map(
    input.catalog.types.map((type) => [
      type.id,
      { part: type.part, lightId: type.lightId },
    ]),
  );
  const labels = new Map(
    input.catalog.labels.map((label) => [label.id, label.groupId]),
  );
  const lights = new Map(
    input.catalog.lights.map((light) => [light.id, light.skillId]),
  );
  if (
    types.size !== input.catalog.types.length ||
    labels.size !== input.catalog.labels.length ||
    lights.size !== input.catalog.lights.length
  )
    throw Error("Catalog contains duplicate IDs");
  const preserve = {
    lightSkillCounts: !!input.preserve?.lightSkillCounts,
    labelCounts: !!input.preserve?.labelCounts,
    setGroupCounts: !!input.preserve?.setGroupCounts,
  };
  const owned = freeze(structuredClone(input.owned));
  const byUid = new Map<string, Readonly<CapturedRune>>();
  const choices: Readonly<CapturedRune>[][] = OWNED_RUNE_SLOTS.map(() => []);
  const traits = new Map<
    string,
    {
      lightSkills: Record<string, number>;
      labelIds: Record<string, number>;
      groups: Record<string, number>;
    }
  >();
  for (const rune of owned) {
    if (!isUid(rune.uid))
      throw Error("Owned UID must be an exact positive uint64 string");
    if (byUid.has(rune.uid))
      throw Error("Owned inventory contains duplicate UID");
    const type = types.get(rune.static_id);
    if (
      !type ||
      !OWNED_RUNE_SLOTS.includes(type.part as OwnedRuneSlot) ||
      (rune.part !== undefined && rune.part !== type.part)
    )
      throw Error(`Unknown or mismatched owned part for UID ${rune.uid}`);
    if (
      !Number.isInteger(rune.level) ||
      rune.level < 0 ||
      typeof rune.light !== "boolean" ||
      !Array.isArray(rune.labels)
    )
      throw Error(`Invalid owned metadata for UID ${rune.uid}`);
    const feature = {
      lightSkills: {} as Record<string, number>,
      labelIds: {} as Record<string, number>,
      groups: {} as Record<string, number>,
    };
    if (preserve.lightSkillCounts && rune.light) {
      const skill = lights.get(type.lightId);
      if (!Number.isSafeInteger(skill) || (skill ?? 0) <= 0)
        throw Error(`Unlocked light cannot be resolved for UID ${rune.uid}`);
      increment(feature.lightSkills, String(skill));
    }
    for (const id of rune.labels) {
      if (!Number.isSafeInteger(id) || id < 1)
        throw Error(`Invalid label for UID ${rune.uid}`);
      if (preserve.labelCounts) {
        if (!labels.has(id))
          throw Error(`Label cannot be resolved for UID ${rune.uid}`);
        increment(feature.labelIds, String(id));
      }
      if (preserve.setGroupCounts) {
        const group = labels.get(id);
        if (!Number.isSafeInteger(group) || (group ?? 0) < 1)
          throw Error(`Label group cannot be resolved for UID ${rune.uid}`);
        // Count every label, not every piece: two labels can contribute twice.
        increment(feature.groups, String(group));
      }
    }
    byUid.set(rune.uid, rune);
    traits.set(rune.uid, feature);
    choices[type.part - 1].push(rune);
  }
  const baselineTuple = tuple(
    OWNED_RUNE_SLOTS.map((slot) => {
      const uid = input.baseline[slot],
        rune = byUid.get(uid);
      if (!isUid(uid) || !rune)
        throw Error(`Baseline slot ${slot} is not actually owned`);
      if (types.get(rune.static_id)?.part !== slot)
        throw Error(`Baseline UID ${uid} belongs to a different slot/part`);
      return uid;
    }),
  );
  if (new Set(baselineTuple).size !== 8)
    throw Error("Baseline reuses an owned UID");
  for (const slot of OWNED_RUNE_SLOTS) {
    choices[slot - 1].sort((a, b) => compareTuple([a.uid], [b.uid]));
    if (lockedSlots.includes(slot))
      choices[slot - 1] = [byUid.get(baselineTuple[slot - 1])!];
    if (!choices[slot - 1].length)
      throw Error(`No owned piece for slot ${slot}`);
  }
  const totals = (
    uids: readonly string[],
    field: "lightSkills" | "labelIds" | "groups",
  ) => {
    const result: Record<string, number> = {};
    for (const uid of uids)
      for (const [key, count] of Object.entries(traits.get(uid)![field]))
        result[key] = (result[key] ?? 0) + count;
    return result;
  };
  const baselineLightSkillCounts = preserve.lightSkillCounts
    ? totals(baselineTuple, "lightSkills")
    : null;
  const baselineLabelCounts = preserve.labelCounts
    ? totals(baselineTuple, "labelIds")
    : null;
  const baselineSetGroupCounts = preserve.setGroupCounts
    ? totals(baselineTuple, "groups")
    : null;
  const scope: OwnedRuneSearchScope = freeze({
    ownedOnly: true,
    fullLoadoutScoring: true,
    lockedSlots,
    preserve,
    baselineLightSkillCounts,
    baselineLabelCounts,
    baselineSetGroupCounts,
    description:
      "Only actual owned eight-slot tuples, retaining locked baseline slots and any requested exact light-skill, label-ID and set-group counts; scores are supplied by the caller, with no inferred stat, set, light or server mechanics.",
  });
  const cartesianProduct = choices.reduce(
    (product, bucket) => product * BigInt(bucket.length),
    1n,
  );
  const algorithm =
    cartesianProduct <= BigInt(Math.min(exactEnumerationBudget, maxEvaluations))
      ? "exact"
      : "beam";
  const counts: OwnedRuneSearchCounts = {
    generated: 0,
    distinctConsidered: 0,
    evaluations: 0,
    supported: 0,
    unsupported: 0,
    duplicateCompletions: 0,
    filtered: 0,
    filterReasons: {},
    unsupportedReasons: {},
  };
  const cache = new Map<string, Cached>();
  const rankedGroups: { score: number; entries: RankedOwnedRuneLoadout[] }[] =
    [];
  let rankedCount = 0,
    depth = 0,
    workSinceYield = 0;
  let termination: OwnedRuneSearchResult["termination"] = "completed";
  let baselineResult: Cached | undefined;
  function ranked(uids: OwnedRuneUidTuple, score: number) {
    let i = 0;
    while (i < rankedGroups.length && rankedGroups[i].score > score) i++;
    if (i === rankedGroups.length || rankedGroups[i].score !== score)
      rankedGroups.splice(i, 0, { score, entries: [] });
    rankedGroups[i].entries.push(
      freeze({ uids, selection: selection(uids), score }),
    );
    rankedCount++;
    while (
      rankedGroups.length > 1 &&
      rankedCount - rankedGroups.at(-1)!.entries.length >= topCount
    )
      rankedCount -= rankedGroups.pop()!.entries.length;
  }
  function progress(): OwnedRuneSearchProgress {
    return freeze({
      algorithm,
      cartesianProduct,
      counts: {
        ...counts,
        filterReasons: { ...counts.filterReasons },
        unsupportedReasons: { ...counts.unsupportedReasons },
      },
      depth,
      bestScore: rankedGroups[0]?.score ?? null,
      scope,
    });
  }
  function* consider(
    uids: OwnedRuneUidTuple,
  ): Generator<OwnedRuneSearchProgress, Cached, void> {
    if (input.isCancelled?.()) throw new SearchStopped("cancelled");
    if (counts.generated >= maxGeneratedCandidates)
      throw new SearchStopped("generation-budget");
    counts.generated++;
    workSinceYield++;
    const key = tupleKey(uids);
    let result = cache.get(key);
    if (result) counts.duplicateCompletions++;
    else {
      counts.distinctConsidered++;
      let filterReason: string | null = null;
      if (
        baselineLightSkillCounts &&
        !sameCounts(totals(uids, "lightSkills"), baselineLightSkillCounts)
      )
        filterReason = "light-skill-counts";
      else if (
        baselineLabelCounts &&
        !sameCounts(totals(uids, "labelIds"), baselineLabelCounts)
      )
        filterReason = "label-counts";
      else if (
        baselineSetGroupCounts &&
        !sameCounts(totals(uids, "groups"), baselineSetGroupCounts)
      )
        filterReason = "set-group-counts";
      if (filterReason) {
        result = { kind: "filtered", reason: filterReason };
        counts.filtered++;
        increment(counts.filterReasons, filterReason);
      } else {
        if (counts.evaluations >= maxEvaluations)
          throw new SearchStopped("evaluation-budget");
        const loadout: OwnedRuneLoadout = freeze({
          uids,
          selection: selection(uids),
          runes: uids.map((uid) => byUid.get(uid)!),
        });
        // Scorer exceptions propagate: a broken model must not silently produce a winner.
        const value = score(loadout);
        counts.evaluations++;
        if (typeof value === "number" && Number.isFinite(value)) {
          result = { kind: "supported", score: value };
          counts.supported++;
          ranked(uids, value);
        } else {
          const reason =
            value === null
              ? "unsupported"
              : typeof value === "number"
                ? "non-finite-score"
                : typeof value?.unsupported === "string" &&
                    value.unsupported.trim()
                  ? value.unsupported.trim()
                  : "invalid-score-result";
          result = { kind: "unsupported", reason };
          counts.unsupported++;
          increment(counts.unsupportedReasons, reason);
        }
      }
      cache.set(key, result);
    }
    if (workSinceYield >= chunkSize) {
      workSinceYield = 0;
      yield progress();
    }
    return result;
  }
  yield progress();
  try {
    baselineResult = yield* consider(baselineTuple);
    if (algorithm === "exact") {
      const index = Array<number>(8).fill(0);
      let done = false;
      depth = 8;
      while (!done) {
        const full = tuple(choices.map((bucket, i) => bucket[index[i]].uid));
        // Baseline was already considered first. It must not consume a second
        // generation when the entire constrained product is just one tuple.
        if (tupleKey(full) !== tupleKey(baselineTuple)) yield* consider(full);
        for (let i = 7; i >= 0; i--) {
          index[i]++;
          if (index[i] < choices[i].length) break;
          index[i] = 0;
          if (i === 0) done = true;
        }
      }
    } else {
      type BeamNode = { prefix: readonly string[]; score: number | null };
      const compareNode = (a: BeamNode, b: BeamNode) => {
        if (a.score !== b.score) {
          if (a.score === null) return 1;
          if (b.score === null) return -1;
          return a.score > b.score ? -1 : 1;
        }
        return compareTuple(a.prefix, b.prefix);
      };
      let beam: BeamNode[] = [
        {
          prefix: [],
          score:
            baselineResult.kind === "supported" ? baselineResult.score : null,
        },
      ];
      for (let slotIndex = 0; slotIndex < 8; slotIndex++) {
        depth = slotIndex + 1;
        const next: BeamNode[] = [];
        for (const parent of beam)
          for (const rune of choices[slotIndex]) {
            const prefix = [...parent.prefix, rune.uid];
            const full = tuple([
              ...prefix,
              ...baselineTuple.slice(prefix.length),
            ]);
            const result = yield* consider(full);
            const node = {
              prefix,
              score: result.kind === "supported" ? result.score : null,
            };
            // Bounded frontier. Equal-score prefixes retain deterministic UID order;
            // omitted tied prefixes are one reason beam output is approximate.
            let lo = 0,
              hi = next.length;
            while (lo < hi) {
              const mid = (lo + hi) >>> 1;
              if (compareNode(node, next[mid]) < 0) hi = mid;
              else lo = mid + 1;
            }
            if (lo < beamWidth) {
              next.splice(lo, 0, node);
              if (next.length > beamWidth) next.pop();
            }
          }
        beam = next;
      }
    }
  } catch (error) {
    if (!(error instanceof SearchStopped)) throw error;
    termination = error.reason;
  }
  const top = rankedGroups.flatMap((group) =>
    group.entries.sort((a, b) => compareTuple(a.uids, b.uids)),
  );
  const exhaustive = algorithm === "exact" && termination === "completed";
  const baseline = freeze({
    uids: baselineTuple,
    selection: selection(baselineTuple),
    score: baselineResult?.kind === "supported" ? baselineResult.score : null,
    unsupportedReason:
      baselineResult?.kind === "unsupported" ? baselineResult.reason : null,
    evaluated: baselineResult !== undefined,
  });
  return freeze({
    ...progress(),
    status:
      termination !== "completed"
        ? "incomplete"
        : algorithm === "exact"
          ? "exact"
          : "approximate",
    termination,
    budgetExhausted:
      termination === "evaluation-budget" ||
      termination === "generation-budget",
    exhaustive,
    optimality:
      exhaustive && counts.unsupported === 0
        ? "within-supported-caller-scores-and-stated-scope"
        : "not-established",
    top,
    baseline,
    tiesAtCutoff: rankedGroups.at(-1)?.entries.length ?? 0,
    limits: {
      maxEvaluations,
      exactEnumerationBudget,
      maxGeneratedCandidates,
      beamWidth,
      topCount,
    },
  });
}

/** Event-loop-friendly consumer for browsers/workers; cancellation can be set
 * from messages between chunks. A caller may provide its own scheduling hook. */
export async function searchOwnedRunes(
  input: OwnedRuneSearchInput,
  onProgress?: (progress: OwnedRuneSearchProgress) => void,
  yieldControl: () => Promise<void> = () =>
    new Promise((resolve) => setTimeout(resolve, 0)),
): Promise<OwnedRuneSearchResult> {
  const generator = createOwnedRuneSearch(input);
  for (;;) {
    const chunk = generator.next();
    if (chunk.done) return chunk.value;
    onProgress?.(chunk.value);
    await yieldControl();
  }
}
