import { describe, expect, it } from "vitest";
import type { CapturedRune } from "./character-profile";
import {
  OWNED_RUNE_SLOTS,
  createOwnedRuneSearch,
  searchOwnedRunes,
  type OwnedRuneSelection,
  type OwnedRuneSearchCatalog,
  type OwnedRuneSearchInput,
  type OwnedRuneSearchResult,
} from "./owned-rune-search";

const name = { en: "test", th: "" };
const catalog: OwnedRuneSearchCatalog = {
  types: OWNED_RUNE_SLOTS.map((part) => ({
    id: part * 100 + 4,
    part,
    quality: 4,
    name,
    lightId: part,
    labelNum: 2,
  })),
  labels: [1, 2, 3].map((id) => ({
    id,
    name,
    groupId: id === 3 ? 2 : 1,
    description: name,
    levels: [],
  })),
  lights: OWNED_RUNE_SLOTS.map((id) => ({
    id,
    skillId: 21000 + id,
    name,
    tooltip: name,
    lockedTooltip: name,
  })),
};
function piece(
  part: number,
  uid: string,
  extra: Partial<CapturedRune> = {},
): CapturedRune {
  return {
    uid,
    static_id: part * 100 + 4,
    part,
    level: 7,
    light: false,
    name: null,
    labels: [],
    deputyAttributeIds: [],
    ...extra,
  };
}
function fixture(alternateSlots: number[] = [1, 2]) {
  const base = OWNED_RUNE_SLOTS.map((part) => piece(part, String(1000 + part)));
  const owned = [
    ...base,
    ...alternateSlots.map((part) => piece(part, String(2000 + part))),
  ];
  const baseline = Object.fromEntries(
    base.map((r) => [r.part!, r.uid]),
  ) as Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, string>;
  return { baseline, owned, catalog };
}
function run(input: OwnedRuneSearchInput): OwnedRuneSearchResult {
  const search = createOwnedRuneSearch(input);
  for (;;) {
    const chunk = search.next();
    if (chunk.done) return chunk.value;
  }
}

describe("joint eight-slot owned Divinity search", () => {
  it("finds a joint gain that independent single-slot ranking would reject", () => {
    const result = run({
      ...fixture(),
      score: ({ selection, runes }) => {
        expect(runes).toHaveLength(8);
        expect(runes.map((r) => r.part)).toEqual([...OWNED_RUNE_SLOTS]);
        const changes =
          Number(selection[1] === "2001") + Number(selection[2] === "2002");
        return changes === 2 ? 200 : changes === 1 ? 80 : 100;
      },
    });
    expect(result.cartesianProduct).toBe(4n);
    expect(result.status).toBe("exact");
    expect(result.counts.evaluations).toBe(4);
    expect(result.exhaustive).toBe(true);
    expect(result.top[0].selection[1]).toBe("2001");
    expect(result.top[0].selection[2]).toBe("2002");
    expect(result.top[0].score).toBe(200);
    expect(result.baseline.score).toBe(100);
  });

  it("locks actual baseline UIDs and reports the reduced Cartesian product", () => {
    const result = run({
      ...fixture(),
      lockedSlots: [1, 3],
      score: ({ selection }) => (selection[2] === "2002" ? 20 : 10),
    });
    expect(result.cartesianProduct).toBe(2n);
    expect(result.counts.evaluations).toBe(2);
    expect(
      result.top.every(
        (r) => r.selection[1] === "1001" && r.selection[3] === "1003",
      ),
    ).toBe(true);
    expect(result.scope.lockedSlots).toEqual([1, 3]);
    expect(() =>
      run({ ...fixture(), lockedSlots: [1, 1], score: () => 1 }),
    ).toThrow("locked slot");
  });

  it("rejects duplicate ownership, invented UIDs and incorrect slot/part metadata", () => {
    const f = fixture();
    expect(() =>
      run({ ...f, owned: [...f.owned, f.owned[0]], score: () => 1 }),
    ).toThrow("duplicate UID");
    expect(() =>
      run({ ...f, baseline: { ...f.baseline, 1: "9999" }, score: () => 1 }),
    ).toThrow("not actually owned");
    expect(() =>
      run({ ...f, baseline: { ...f.baseline, 1: "1002" }, score: () => 1 }),
    ).toThrow("different slot/part");
    expect(() =>
      run({
        ...f,
        owned: [piece(1, "1001", { part: 2 }), ...f.owned.slice(1)],
        score: () => 1,
      }),
    ).toThrow("mismatched owned part");
    expect(() =>
      run({
        ...f,
        owned: [piece(1, "1001", { static_id: 99999 }), ...f.owned.slice(1)],
        score: () => 1,
      }),
    ).toThrow("Unknown");
    expect(() =>
      run({
        ...f,
        baseline: { ...f.baseline, 9: "1001" } as OwnedRuneSelection,
        score: () => 1,
      }),
    ).toThrow("exactly slots");
  });

  it("never changes owned levels/rolls and protects nested input from the scorer", () => {
    const f = fixture();
    f.owned[0].deputyAttributeIds.push(30005, 30005);
    f.owned[0].attributes = [
      {
        attrId: 5,
        rawValue: 105,
        displayValue: 105,
        isPercentage: false,
        name,
      },
    ];
    const before = JSON.stringify(f);
    run({
      ...f,
      score: ({ runes, uids, selection }) => {
        expect(Object.isFrozen(runes[0].deputyAttributeIds)).toBe(true);
        expect(Object.isFrozen(runes[0].attributes?.[0])).toBe(true);
        expect(Object.isFrozen(uids)).toBe(true);
        expect(Object.isFrozen(selection)).toBe(true);
        expect(() => runes[0].labels.push(3)).toThrow();
        return runes.reduce((s, r) => s + r.level, 0);
      },
    });
    expect(JSON.stringify(f)).toBe(before);
  });

  it("keeps exact uint64 UID strings above Number.MAX_SAFE_INTEGER", () => {
    const f = fixture([]),
      old = f.owned[0].uid;
    f.owned[0].uid = "18446744073709551615";
    f.baseline[1] = f.owned[0].uid;
    const result = run({
      ...f,
      score: ({ uids }) => {
        expect(uids[0]).toBe("18446744073709551615");
        return 1;
      },
    });
    expect(result.top[0].uids[0]).not.toBe(old);
    expect(() =>
      run({
        ...f,
        owned: [piece(1, "18446744073709551616"), ...f.owned.slice(1)],
        score: () => 1,
      }),
    ).toThrow("uint64");
    expect(() =>
      run({
        ...f,
        owned: [piece(1, "01001"), ...f.owned.slice(1)],
        score: () => 1,
      }),
    ).toThrow("uint64");
  });

  it("filters unlocked light skill signatures, not merely the number of lights", () => {
    const f = fixture([1]);
    f.owned[0].light = true;
    f.owned[8].light = true;
    f.owned[8].static_id = 105;
    const c = {
      ...catalog,
      types: [...catalog.types, { ...catalog.types[0], id: 105, lightId: 2 }],
    };
    const calls: string[] = [];
    const result = run({
      ...f,
      catalog: c,
      preserve: { lightSkillCounts: true },
      score: ({ selection }) => {
        calls.push(selection[1]);
        return 1;
      },
    });
    expect(calls).toEqual(["1001"]);
    expect(result.scope.baselineLightSkillCounts).toEqual({ "21001": 1 });
    expect(result.counts.filtered).toBe(1);
    expect(result.counts.filterReasons).toEqual({ "light-skill-counts": 1 });
    expect(result.top).toHaveLength(1);
    expect(() =>
      run({
        ...f,
        catalog: { ...c, lights: [] },
        preserve: { lightSkillCounts: true },
        score: () => 1,
      }),
    ).toThrow("light cannot be resolved");
  });

  it("can preserve label groups while permitting different label IDs in the same group", () => {
    const f = fixture([1]);
    f.owned[0].labels = [1, 1];
    f.owned[8].labels = [1, 2];
    const group = run({
      ...f,
      preserve: { setGroupCounts: true },
      score: ({ selection }) => (selection[1] === "2001" ? 2 : 1),
    });
    expect(group.counts.evaluations).toBe(2);
    expect(group.top[0].selection[1]).toBe("2001");
    expect(group.scope.baselineSetGroupCounts).toEqual({ "1": 2 });
    const label = run({
      ...f,
      preserve: { labelCounts: true },
      score: () => 1,
    });
    expect(label.counts.filtered).toBe(1);
    expect(label.scope.baselineLabelCounts).toEqual({ "1": 2 });
    expect(label.top[0].selection[1]).toBe("1001");
  });

  it("counts each label for sets and allows a coordinated label redistribution", () => {
    const f = fixture();
    f.owned[0].labels = [1, 1];
    f.owned[8].labels = [];
    f.owned[9].labels = [2, 2];
    const result = run({
      ...f,
      preserve: { setGroupCounts: true },
      score: ({ selection }) =>
        selection[1] === "2001" && selection[2] === "2002" ? 100 : 1,
    });
    expect(result.counts.evaluations).toBe(2);
    expect(result.counts.filtered).toBe(2);
    expect(result.top[0].score).toBe(100);
    expect(result.scope.baselineSetGroupCounts).toEqual({ "1": 2 });
    f.owned[9].labels = [999];
    expect(() =>
      run({ ...f, preserve: { setGroupCounts: true }, score: () => 1 }),
    ).toThrow("group cannot be resolved");
  });

  it("does not rank unsupported scores as zero or infer an optimum over unknowns", () => {
    const result = run({
      ...fixture(),
      score: ({ selection }) => {
        if (selection[1] === "2001")
          return { unsupported: "unknown light uptime" };
        return selection[2] === "2002" ? -1 : -2;
      },
    });
    expect(result.top.map((r) => r.score)).toEqual([-1, -2]);
    expect(result.counts.unsupported).toBe(2);
    expect(result.counts.unsupportedReasons).toEqual({
      "unknown light uptime": 2,
    });
    expect(result.status).toBe("exact");
    expect(result.exhaustive).toBe(true);
    expect(result.optimality).toBe("not-established");
    const unknown = run({
      ...fixture([1]),
      score: ({ selection }) => (selection[1] === "1001" ? null : 5),
    });
    expect(unknown.baseline.score).toBeNull();
    expect(unknown.baseline.unsupportedReason).toBe("unsupported");
    expect(unknown.top).toHaveLength(1);
    expect(unknown.top[0].score).toBe(5);
    const nonFinite = run({
      ...fixture([1]),
      score: ({ selection }) => (selection[1] === "1001" ? NaN : Infinity),
    });
    expect(nonFinite.top).toEqual([]);
    expect(nonFinite.counts.unsupportedReasons).toEqual({
      "non-finite-score": 2,
    });
    const named = run({
      ...fixture([1]),
      score: () => ({ unsupported: "__proto__" }),
    });
    expect(Object.hasOwn(named.counts.unsupportedReasons, "__proto__")).toBe(
      true,
    );
    expect(named.counts.unsupportedReasons["__proto__"]).toBe(2);
  });

  it("retains every cutoff tie as distinct tuples and keeps the baseline independently", () => {
    const tied = run({ ...fixture(), topCount: 1, score: () => 7 });
    expect(tied.top).toHaveLength(4);
    expect(tied.tiesAtCutoff).toBe(4);
    expect(new Set(tied.top.map((r) => r.uids.join(","))).size).toBe(4);
    const result = run({
      ...fixture(),
      topCount: 1,
      score: ({ selection }) =>
        selection[1] === "2001" && selection[2] === "2002" ? 10 : -10,
    });
    expect(result.top).toHaveLength(1);
    expect(result.baseline.score).toBe(-10);
    expect(result.baseline.selection).toEqual(fixture().baseline);
  });

  it("uses deterministic bounded beam search for large products and marks it approximate", () => {
    const f = fixture([...OWNED_RUNE_SLOTS]);
    const options = {
      beamWidth: 2,
      exactEnumerationBudget: 1,
      maxEvaluations: 100,
      topCount: 3,
      score: ({ selection }: Parameters<OwnedRuneSearchInput["score"]>[0]) =>
        OWNED_RUNE_SLOTS.reduce(
          (n, s) => n + (selection[s] === String(2000 + s) ? s : 0),
          0,
        ),
    };
    const a = run({ ...f, ...options }),
      b = run({ ...f, owned: [...f.owned].reverse(), ...options });
    expect(a.algorithm).toBe("beam");
    expect(a.status).toBe("approximate");
    expect(a.exhaustive).toBe(false);
    expect(a.optimality).toBe("not-established");
    expect(a.cartesianProduct).toBe(256n);
    expect(a.top).toEqual(b.top);
    expect(a.counts).toEqual(b.counts);
    expect(a.counts.evaluations).toBeLessThanOrEqual(100);
    expect(a.baseline.score).toBe(0);
    expect(a.counts.generated).toBeLessThanOrEqual(1 + 2 + 7 * 4);
  });

  it("reports a BigInt Cartesian product without rounding or attempting enumeration", () => {
    const owned = OWNED_RUNE_SLOTS.flatMap((part) =>
      Array.from({ length: 100 }, (_, i) =>
        piece(part, String(part * 1000 + i + 1)),
      ),
    );
    const baseline = Object.fromEntries(
      OWNED_RUNE_SLOTS.map((part) => [part, String(part * 1000 + 1)]),
    ) as OwnedRuneSelection;
    const result = run({
      owned,
      baseline,
      catalog,
      maxEvaluations: 1,
      score: () => 1,
    });
    expect(result.cartesianProduct).toBe(10_000_000_000_000_000n);
    expect(result.counts.evaluations).toBe(1);
    expect(result.termination).toBe("evaluation-budget");
    expect(result.baseline.evaluated).toBe(true);
  });

  it("enforces evaluation and generated-candidate budgets without dropping the baseline", () => {
    const f = fixture([...OWNED_RUNE_SLOTS]);
    const result = run({
      ...f,
      maxEvaluations: 3,
      score: ({ selection }) => Number(selection[1] === "2001"),
    });
    expect(result.counts.evaluations).toBe(3);
    expect(result.budgetExhausted).toBe(true);
    expect(result.status).toBe("incomplete");
    expect(result.termination).toBe("evaluation-budget");
    expect(result.baseline.evaluated).toBe(true);
    const generated = run({ ...f, maxGeneratedCandidates: 2, score: () => 1 });
    expect(generated.counts.generated).toBe(2);
    expect(generated.termination).toBe("generation-budget");
    const only = run({
      ...fixture([]),
      maxEvaluations: 1,
      maxGeneratedCandidates: 1,
      score: () => 3,
    });
    expect(only.status).toBe("exact");
    expect(only.budgetExhausted).toBe(false);
    expect(only.counts.evaluations).toBe(1);
    expect(() => run({ ...f, maxEvaluations: 0, score: () => 1 })).toThrow(
      "maxEvaluations",
    );
  });

  it("yields bounded chunks and allows cancellation between chunks", () => {
    let cancelled = false;
    const search = createOwnedRuneSearch({
      ...fixture(),
      chunkSize: 1,
      isCancelled: () => cancelled,
      score: () => 1,
    });
    const first = search.next();
    expect(first.done).toBe(false);
    expect(first.value.counts.evaluations).toBe(0);
    const baseline = search.next();
    expect(baseline.done).toBe(false);
    expect(baseline.value.counts.evaluations).toBe(1);
    cancelled = true;
    const final = search.next();
    expect(final.done).toBe(true);
    expect(final.value.termination).toBe("cancelled");
    expect(final.value.counts.evaluations).toBe(1);
    expect(final.value.baseline.evaluated).toBe(true);
    const before = run({
      ...fixture(),
      isCancelled: () => true,
      score: () => {
        throw Error("must not execute");
      },
    });
    expect(before.termination).toBe("cancelled");
    expect(before.baseline.evaluated).toBe(false);
    expect(before.top).toEqual([]);
  });

  it("offers an event-loop-friendly async consumer with progress/cancellation", async () => {
    let cancelled = false,
      yielded = 0;
    const result = await searchOwnedRunes(
      {
        ...fixture(),
        chunkSize: 1,
        isCancelled: () => cancelled,
        score: () => 1,
      },
      (progress) => {
        if (progress.counts.evaluations === 2) cancelled = true;
      },
      async () => {
        yielded++;
      },
    );
    expect(yielded).toBe(3);
    expect(result.termination).toBe("cancelled");
    expect(result.counts.evaluations).toBe(2);
  });

  it("propagates broken scoring models instead of turning failures into results", () => {
    expect(() =>
      run({
        ...fixture(),
        score: () => {
          throw Error("invalid model");
        },
      }),
    ).toThrow("invalid model");
  });
});
