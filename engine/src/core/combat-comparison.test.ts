import { describe, expect, it } from "vitest";
import {
  compareCombatBuilds,
  DEFAULT_COMPARISON_SECONDS,
  type CombatComparisonBuild,
  type CombatComparisonContext,
  type CombatComparisonRequest,
} from "./combat-comparison";
import type { CombatSimulationInput } from "./combat-simulation";
import { createEffectSelection } from "./effect-rules";

const context = (): CombatComparisonContext => ({
  characterUid: "4611686018427387905",
  sourceSnapshotKey: "immutable-large-source-sha256",
  modelRevision: "caller-formula-fixture-v1",
  scenarioKey: "Phreeoni-160-Large-Neutral-fixed-defence-normal-rotation",
  channels: [{ kind: "component", id: "normal", label: "Normal attack" }],
});

function build(
  ctx: CombatComparisonContext,
  patch: Partial<CombatComparisonBuild["input"]> = {},
): CombatComparisonBuild {
  return {
    label: "Baseline",
    input: {
      seed: 42,
      attackRate: 2,
      criticalChance: 100,
      normal: { nonCriticalHit: 300, criticalHit: 1000, element: "Neutral" },
      target: { kind: "MVP", race: "Brute", size: "Large", element: "Neutral" },
      baseline: {
        critDamageMultiplier: 3,
        atkMultiplier: 2,
        elementEnhancePercent: 0,
        finalDamageBonusPercent: 0,
      },
      components: [],
      effects: [],
      ...patch,
    },
    evidence: {
      characterUid: ctx.characterUid,
      sourceSnapshotKey: ctx.sourceSnapshotKey,
      modelRevision: ctx.modelRevision,
      scenarioKey: ctx.scenarioKey,
      hitSemantics: "unbuffed-hit-inputs",
      channels: ctx.channels.map((c) => ({
        kind: c.kind,
        id: c.id,
        status: "modeled",
        notes: ["Caller-provided test formula, not a recovered game formula"],
      })),
      modelUncertainties: ["Synthetic coefficients are a test fixture"],
    },
  };
}

function request(
  patch: Partial<CombatComparisonRequest> = {},
): CombatComparisonRequest {
  const ctx = context();
  const baseline = build(ctx);
  return {
    context: ctx,
    baseline,
    candidate: { ...build(ctx), label: "Candidate" },
    pairs: 8,
    ...patch,
  };
}

describe("paired modeled-total DPS comparison", () => {
  it("compares caller-supplied nonlinear Falcon damage instead of normal damage alone", async () => {
    const ctx = context();
    ctx.channels.push(
      { kind: "component", id: "bird", label: "Falcon" },
      { kind: "component", id: "wolf", label: "Warg" },
    );
    // This caller supplies DEX^1.8. The comparison core invents no Falcon law.
    const assemble = (dex: number, normalCrit: number) =>
      build(ctx, {
        normal: {
          nonCriticalHit: 300,
          criticalHit: normalCrit,
          element: "Neutral",
        },
        components: [
          {
            id: "bird",
            label: "Falcon",
            category: "bird",
            element: "Neutral",
            hit: 1000 * (dex / 1000) ** 1.8,
            rate: 1,
          },
          {
            id: "wolf",
            label: "Warg",
            category: "wolf",
            element: "Neutral",
            hit: 100,
            rate: 0.5,
          },
        ],
      });
    const baseline = assemble(1000, 1000);
    const dexBuild = assemble(1100, 1050);
    const critBuild = assemble(1000, 1100);
    const dex = await compareCombatBuilds({
      context: ctx,
      baseline,
      candidate: dexBuild,
      pairs: 3,
    });
    const crit = await compareCombatBuilds({
      context: ctx,
      baseline,
      candidate: critBuild,
      pairs: 3,
    });
    expect(dex.duration).toBe(DEFAULT_COMPARISON_SECONDS);
    expect(dex.total?.dps.baselineIndex).toBe(100);
    expect(dex.total?.dps.baseline).toBeCloseTo(3050);
    expect(
      dex.components.find((c) => c.id === "normal")?.dps.diffPercent,
    ).toBeCloseTo(5);
    expect(
      crit.components.find((c) => c.id === "normal")?.dps.diffPercent,
    ).toBeCloseTo(10);
    expect(
      dex.components.find((c) => c.id === "bird")?.dps.diffPercent,
    ).toBeCloseTo((1.1 ** 1.8 - 1) * 100);
    expect(dex.total!.dps.diffPercent!).toBeGreaterThan(
      crit.total!.dps.diffPercent!,
    );
    expect(
      dex.components.reduce(
        (sum, c) => sum + c.contributionToTotalDiffPercent!,
        0,
      ),
    ).toBeCloseTo(dex.total!.dps.diffPercent!);
    expect(
      dex.components.reduce((sum, c) => sum + c.baselineDamageSharePercent!, 0),
    ).toBeCloseTo(100);
    expect(dex.coverage.status).toBe("complete-declared-scope");
    expect(dex.modelUncertainty.quantified).toBe(false);
  });

  it("uses common seeds and stable source IDs for same-input zero Diff despite random procs", async () => {
    const ctx = context();
    ctx.channels.push({ kind: "component", id: "bird", label: "Falcon" });
    const baseline = build(ctx, {
      criticalChance: 35,
      components: [
        {
          id: "bird",
          label: "Falcon",
          category: "bird",
          hit: 1000,
          rate: 0,
          element: "Neutral",
          triggeredBy: { categories: ["normal"], chancePercent: 30 },
        },
      ],
    });
    const comparison = {
      context: ctx,
      baseline,
      candidate: {
        ...baseline,
        label: "Candidate",
        input: { ...baseline.input, seed: 999 },
      },
      pairs: 24,
    };
    const a = await compareCombatBuilds(comparison);
    expect(a).toEqual(await compareCombatBuilds(comparison));
    expect(a.total!.baselineDpsSpread.standardDeviation).toBeGreaterThan(0);
    expect(a.total!.pairedDpsDifferenceSpread.standardDeviation).toBe(0);
    expect(a.total!.dps.diffPercent).toBe(0);
    expect(a.total!.dps.candidateIndex).toBe(100);
    expect(a.seeds).toHaveLength(24);
    expect(new Set(a.seeds).size).toBe(24);
    expect(a.assumptions.some((note) => note.includes("draw ordinal"))).toBe(
      true,
    );
  });

  it("accounts for proc cooldown/delay, packet frequency and the half-open 60-second boundary", async () => {
    const ctx = context();
    ctx.channels.push(
      { kind: "component", id: "bird", label: "Falcon" },
      { kind: "component", id: "wolf", label: "Warg" },
      { kind: "component", id: "skill", label: "Skill" },
    );
    const baseline = build(ctx, {
      components: [
        {
          id: "bird",
          label: "Falcon",
          category: "bird",
          hit: 1000,
          rate: 0,
          element: "Neutral",
          triggeredBy: {
            categories: ["normal"],
            chancePercent: 100,
            cooldownSeconds: 2,
            delaySeconds: 1,
          },
        },
        {
          id: "wolf",
          label: "Warg",
          category: "wolf",
          hit: 100,
          rate: 0,
          element: "Neutral",
          times: [0, 59.9, 60],
        },
        {
          id: "skill",
          label: "Skill",
          category: "skill",
          hit: 300,
          rate: 0,
          element: "Neutral",
          times: [5, 10, 60],
        },
      ],
    });
    const candidate = {
      ...baseline,
      input: {
        ...baseline.input,
        components: baseline.input.components!.map((c) =>
          c.id !== "bird"
            ? c
            : {
                ...c,
                triggeredBy: { ...c.triggeredBy!, cooldownSeconds: 1 },
              },
        ),
      },
    };
    const r = await compareCombatBuilds({
      context: ctx,
      baseline,
      candidate,
      pairs: 1,
    });
    expect(r.components.find((c) => c.id === "normal")?.meanHits.baseline).toBe(
      120,
    );
    expect(r.components.find((c) => c.id === "bird")?.meanHits).toMatchObject({
      baseline: 30,
      candidate: 59,
    });
    expect(r.components.find((c) => c.id === "wolf")?.meanHits.baseline).toBe(
      2,
    );
    expect(r.components.find((c) => c.id === "skill")?.meanHits.baseline).toBe(
      2,
    );
    expect(r.total!.meanDamage.absolute).toBe(29_000);
    expect(r.total!.dps.absolute).toBeCloseTo(29_000 / 60);
  });

  it("does not select a maximum-proc seed or average component percentages equally", async () => {
    const ctx = context();
    ctx.channels.push({ kind: "component", id: "bird", label: "Falcon" });
    const baseline = build(ctx, {
      components: [
        {
          id: "bird",
          label: "Falcon",
          category: "bird",
          hit: 10,
          rate: 0,
          element: "Neutral",
          triggeredBy: { categories: ["normal"], chancePercent: 20 },
        },
      ],
    });
    const candidate = {
      ...baseline,
      input: {
        ...baseline.input,
        components: [{ ...baseline.input.components![0], hit: 20 }],
      },
    };
    const r = await compareCombatBuilds({
      context: ctx,
      baseline,
      candidate,
      pairs: 24,
    });
    expect(
      r.components.find((c) => c.id === "bird")?.dps.diffPercent,
    ).toBeCloseTo(100);
    expect(r.total!.dps.diffPercent!).toBeLessThan(1);
    expect(r.total!.candidateDpsSpread.max).toBeGreaterThan(
      r.total!.dps.candidate,
    );
    expect(r.total!.dps.diffPercent).toBeCloseTo(
      (r.total!.candidateDpsSpread.mean / r.total!.baselineDpsSpread.mean - 1) *
        100,
    );
  });

  it("keeps zero-baseline ratios undefined while still comparing absolute DPS", async () => {
    const r = request();
    r.baseline.input.normal = {
      nonCriticalHit: 0,
      criticalHit: 0,
      element: "Neutral",
    };
    const result = await compareCombatBuilds(r);
    expect(result.total!.dps).toMatchObject({
      baseline: 0,
      candidate: 2000,
      absolute: 2000,
      diffPercent: null,
      baselineIndex: null,
      candidateIndex: null,
      zeroBaseline: true,
    });
    expect(result.total!.pairedDiffPercentSpread).toBeNull();
    expect(result.total!.zeroBaselinePairs).toBe(8);
    r.candidate.input.normal = { ...r.baseline.input.normal };
    expect((await compareCombatBuilds(r)).total!.dps.absolute).toBe(0);
  });

  it("makes missing applicable damage channels partial rather than zero-damage complete", async () => {
    const r = request();
    r.context.channels.push({ kind: "component", id: "bird", label: "Falcon" });
    for (const b of [r.baseline, r.candidate]) {
      b.evidence.channels.push({
        kind: "component",
        id: "bird",
        status: "unresolved",
        notes: [
          "Falcon frequency and formula are not resolved for this captured build",
        ],
      });
    }
    const result = await compareCombatBuilds(r);
    expect(result.coverage).toMatchObject({
      status: "partial",
      baselineComplete: false,
      candidateComplete: false,
    });
    expect(
      result.coverage.issues.some((note) => note.includes("component:bird")),
    ).toBe(true);
    expect(result.total!.dps.diffPercent).toBe(0);
    expect(
      result.modelUncertainty.notes.some((note) =>
        note.includes("test fixture"),
      ),
    ).toBe(true);
  });

  it("permits an explicitly unused Warg, but rejects missing evidence and false exclusions", async () => {
    const r = request();
    r.context.channels.push({ kind: "component", id: "wolf", label: "Warg" });
    await expect(compareCombatBuilds(r)).rejects.toThrow(
      "missing explicit channel evidence",
    );
    for (const b of [r.baseline, r.candidate])
      b.evidence.channels.push({
        kind: "component",
        id: "wolf",
        status: "not-applicable",
        notes: ["No Warg used in this scenario"],
      });
    expect((await compareCombatBuilds(r)).coverage.status).toBe(
      "complete-declared-scope",
    );
    r.candidate.input.components = [
      {
        id: "wolf",
        label: "Warg",
        category: "wolf",
        hit: 100,
        rate: 1,
        element: "Neutral",
      },
    ];
    await expect(compareCombatBuilds(r)).rejects.toThrow(
      "cannot be not-applicable",
    );
  });

  it("downgrades excluded engine effects even when caller evidence claims modeled", async () => {
    const r = request();
    r.context.channels.push({ kind: "effect", id: "flash", label: "Flash" });
    for (const b of [r.baseline, r.candidate]) {
      b.input.effects = [
        {
          ...createEffectSelection("flash"),
          enabled: true,
          chancePercent: 20,
          cooldownStarts: "trigger",
        },
      ];
      b.evidence.channels.push({
        kind: "effect",
        id: "flash",
        status: "modeled",
        notes: [],
      });
    }
    const result = await compareCombatBuilds(r);
    expect(result.coverage.status).toBe("partial");
    expect(
      result.coverage.issues.some((note) =>
        note.includes("select Flash damage bucket"),
      ),
    ).toBe(true);
  });

  it("keeps extra card damage in components while presenting attribution without double counting", async () => {
    const r = request();
    r.context.channels.push({
      kind: "effect",
      id: "faceworm",
      label: "Faceworm",
    });
    r.baseline.evidence.channels.push({
      kind: "effect",
      id: "faceworm",
      status: "not-applicable",
      notes: ["Baseline does not equip this set"],
    });
    r.candidate.evidence.channels.push({
      kind: "effect",
      id: "faceworm",
      status: "modeled",
      notes: [],
    });
    r.candidate.input.effects = [
      {
        ...createEffectSelection("faceworm"),
        enabled: true,
        facewormCoefficient: 0.1,
      },
    ];
    const result = await compareCombatBuilds(r);
    expect(result.total!.dps.diffPercent).toBeCloseTo(10);
    expect(
      result.components.reduce((sum, c) => sum + c.dps.candidate, 0),
    ).toBeCloseTo(result.total!.dps.candidate);
    expect(
      result.effects.find((e) => e.id === "faceworm")?.attributedDps.candidate,
    ).toBeCloseTo(200);
  });

  it("handles a random extra-damage component first appearing after the first paired run", async () => {
    const r = request({ duration: 1, pairs: 128 });
    r.context.channels.push({
      kind: "effect",
      id: "faceworm",
      label: "Faceworm",
    });
    r.baseline.evidence.channels.push({
      kind: "effect",
      id: "faceworm",
      status: "not-applicable",
      notes: ["No set in baseline"],
    });
    r.candidate.evidence.channels.push({
      kind: "effect",
      id: "faceworm",
      status: "modeled",
      notes: [],
    });
    for (const b of [r.baseline, r.candidate]) {
      b.input.attackRate = 1;
      b.input.criticalChance = 5;
    }
    r.candidate.input.effects = [
      {
        ...createEffectSelection("faceworm"),
        enabled: true,
        facewormCoefficient: 0.1,
      },
    ];
    const result = await compareCombatBuilds(r);
    expect(
      result.components.find((c) => c.id === "effect:faceworm")?.dps.candidate,
    ).toBeGreaterThan(0);
    expect(
      result.components.find((c) => c.id === "effect:faceworm")?.label,
    ).toContain("Faceworm");
    expect(
      result.components.reduce((sum, c) => sum + c.dps.candidate, 0),
    ).toBeCloseTo(result.total!.dps.candidate);
  });

  it.each([
    { size: "Small" },
    { kind: "MINI" as const },
    { element: "Shadow" },
    { statuses: ["poison"] },
    { race: "Demon" },
  ])("rejects target/status differences: %j", async (targetPatch) => {
    const r = request();
    r.candidate.input.target = { ...r.candidate.input.target, ...targetPatch };
    await expect(compareCombatBuilds(r)).rejects.toThrow("different targets");
  });

  it.each([
    "characterUid",
    "sourceSnapshotKey",
    "modelRevision",
    "scenarioKey",
  ] as const)(
    "rejects stale or incomparable %s before scoring",
    async (key) => {
      const r = request();
      r.candidate.evidence[key] = "different";
      await expect(compareCombatBuilds(r)).rejects.toThrow(
        `incomparable ${key}`,
      );
    },
  );

  it("requires identical durations and fresh unbuffed semantics", async () => {
    const r = request();
    r.baseline.input.duration = 60;
    r.candidate.input.duration = 300;
    await expect(compareCombatBuilds(r)).rejects.toThrow(
      "different combat durations",
    );
    r.candidate.input.duration = 60;
    r.candidate.evidence.hitSemantics =
      "already-buffed" as "unbuffed-hit-inputs";
    await expect(compareCombatBuilds(r)).rejects.toThrow("unbuffed semantics");
  });

  it("rejects changed shared stacking assumptions or redefined component categories", async () => {
    const r = request();
    r.baseline.input.bossStacking = "additive";
    r.candidate.input.bossStacking = "independent";
    await expect(compareCombatBuilds(r)).rejects.toThrow(
      "boss-stacking assumptions",
    );
    const ctx = context();
    ctx.channels.push({ kind: "component", id: "pet", label: "Pet" });
    const baseline = build(ctx, {
      components: [
        {
          id: "pet",
          label: "Pet",
          category: "bird",
          hit: 100,
          rate: 1,
          element: "Neutral",
        },
      ],
    });
    const candidate = build(ctx, {
      components: [{ ...baseline.input.components![0], category: "wolf" }],
    });
    await expect(
      compareCombatBuilds({ context: ctx, baseline, candidate }),
    ).rejects.toThrow("semantic category");
  });

  it("supports stable hypothetical identities without claiming an owned-character import", async () => {
    const ctx = context();
    ctx.characterUid = "hypothetical:calculator-baseline";
    const result = await compareCombatBuilds({
      context: ctx,
      baseline: build(ctx),
      candidate: build(ctx),
      pairs: 1,
    });
    expect(result.total!.dps.diffPercent).toBe(0);
  });

  it("bounds simulation work and rejects invalid runs or duration", async () => {
    await expect(compareCombatBuilds(request({ pairs: 201 }))).rejects.toThrow(
      "pairs",
    );
    await expect(compareCombatBuilds(request({ duration: 0 }))).rejects.toThrow(
      "duration",
    );
    await expect(
      compareCombatBuilds(request({ packetBudget: 1 })),
    ).rejects.toThrow("packet budget");
    await expect(
      compareCombatBuilds(request({ duration: 3600, pairs: 200 })),
    ).rejects.toThrow("packet budget");
  });

  it.each([false, true])(
    "bounds multi-hit Ace consumption for direct/choice activation (choice=%s)",
    async (choice) => {
      const ctx = context();
      ctx.channels.push({ kind: "component", id: "boom", label: "Boomerang" });
      if (choice)
        ctx.channels.push({ kind: "component", id: "nature", label: "Nature" });
      const source = build(ctx, {
        aceTamer: {
          bonusPercentPerStack: 5,
          maxStacks: 6,
          durationSeconds: 7,
          expiry: "refresh-all",
          gainTiming: "after-hit",
          consumedHitBonus: "snapshot",
          consumedHitGain: "once",
        },
        components: [
          {
            id: "boom",
            label: "Boomerang",
            category: "bird",
            element: "Neutral",
            hit: 100,
            rate: 0,
            ace: { gainStack: true, consumeAll: { hitSpacingSeconds: 0 } },
            ...(!choice
              ? {
                  triggeredBy: {
                    categories: ["normal" as const],
                    chancePercent: 100,
                  },
                }
              : {}),
          },
          ...(choice
            ? [
                {
                  id: "nature",
                  label: "Nature",
                  category: "bird" as const,
                  element: "Neutral",
                  hit: 0,
                  rate: 0,
                  triggeredBy: {
                    categories: ["normal" as const],
                    chancePercent: 100,
                    chooseOneReady: {
                      allUnavailable: "skip" as const,
                      candidates: [
                        { componentId: "boom", weight: 1, cooldownSeconds: 0 },
                      ],
                    },
                  },
                },
              ]
            : []),
        ],
      });
      // 120 normal packets + worst-case 6 generated hits per activation,
      // across both builds. Reject before simulation even if this fixture has
      // no stack source and would actually emit zero Boomerang packets.
      await expect(
        compareCombatBuilds({
          context: ctx,
          baseline: source,
          candidate: source,
          pairs: 1,
          packetBudget: 1000,
        }),
      ).rejects.toThrow("packet budget");
    },
  );

  it("cooperatively cancels at pair boundaries, reporting only completed pairs", async () => {
    let cancelled = false;
    const progress: number[] = [];
    const result = await compareCombatBuilds(request({ pairs: 20 }), {
      cancelled: () => cancelled,
      yieldEveryPairs: 1,
      onProgress: (done) => progress.push(done),
      yieldControl: async () => {
        if (progress.length === 3) cancelled = true;
      },
    });
    expect(result.status).toBe("cancelled");
    expect(result.completedPairs).toBe(3);
    expect(progress).toEqual([1, 2, 3]);
    expect(result.total!.dps.diffPercent).toBe(0);
    const empty = await compareCombatBuilds(request(), {
      cancelled: () => true,
    });
    expect(empty.total).toBeNull();
    expect(empty.completedPairs).toBe(0);
  });

  it("discards an unmatched baseline run when cancellation arrives before its candidate", async () => {
    let checks = 0;
    const result = await compareCombatBuilds(request(), {
      cancelled: () => ++checks >= 2,
    });
    expect(result.completedPairs).toBe(0);
    expect(result.seeds).toEqual([]);
    expect(result.total).toBeNull();
  });

  it("does not mutate source builds or caller-provided timing arrays", async () => {
    const r = request();
    const before = JSON.stringify(r);
    await compareCombatBuilds(r);
    expect(JSON.stringify(r)).toBe(before);
  });

  it("captures immutable simulation data before edits made during an asynchronous yield", async () => {
    const r = request({ pairs: 4 });
    const result = await compareCombatBuilds(r, {
      yieldEveryPairs: 1,
      yieldControl: async () => {
        r.candidate.input.normal.criticalHit = 9000;
        r.candidate.evidence.sourceSnapshotKey = "edited-during-run";
      },
    });
    expect(result.total!.dps.diffPercent).toBe(0);
    expect(result.total!.dps.candidate).toBe(2000);
    expect(r.candidate.input.normal.criticalHit).toBe(9000);
  });
});
