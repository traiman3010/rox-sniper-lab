import { describe, expect, it } from "vitest";
import { defaultBuild } from "./model";
import {
  calibrationContext,
  compareMeasurement,
  exportCalibration,
  importCalibration,
  mergeCalibration,
  parseCalibrationRecord,
  parseCalibrationStore,
  parseCsv,
  suggestedPrediction,
  summarizeMeasurement,
  wilsonInterval,
} from "./calibration";
import type { CalibrationRecord } from "./calibration";
import type { Catalog, DamageResult } from "./types";

function record(patch: Partial<CalibrationRecord> = {}) {
  const build = defaultBuild();
  return parseCalibrationRecord({
    version: 1,
    id: "measurement-1",
    recordedAt: "2026-10-14T00:00:00.000Z",
    patch: "4.3.0-test",
    label: "ฮิตคริฐาน",
    category: "normal-crit",
    countUnit: "individual-hit",
    observedHit: 100,
    prediction: {
      value: 110,
      unit: "damage/hit",
      source: "สูตรที่ต้องทดสอบ",
      independent: true,
    },
    target: {
      id: build.targetId,
      name: "Gloom Under Night",
      element: "Ghost",
      race: "Formless",
      size: "Large",
    },
    buildSnapshot: build,
    ...patch,
  });
}
describe("measured-versus-predicted comparisons", () => {
  it("uses observed/predicted ratio and signed prediction error relative to the actual observation", () => {
    const summary = summarizeMeasurement(record());
    expect(summary.ratio).toBeCloseTo(100 / 110);
    expect(summary.difference).toBe(10);
    expect(summary.errorPercent).toBeCloseTo(10);
    expect(compareMeasurement(110, 100).errorPercent).toBeCloseTo(-100 / 11);
  });
  it("keeps zero damage and missing predictions distinct without Infinity/NaN", () => {
    expect(compareMeasurement(0, 0)).toEqual({
      ratio: null,
      difference: 0,
      errorPercent: 0,
    });
    expect(compareMeasurement(0, 10)).toEqual({
      ratio: 0,
      difference: 10,
      errorPercent: null,
    });
    expect(compareMeasurement(10, 0)).toEqual({
      ratio: null,
      difference: -10,
      errorPercent: -100,
    });
    expect(compareMeasurement(10, null)).toEqual({
      ratio: null,
      difference: null,
      errorPercent: null,
    });
  });
  it.each([NaN, Infinity, -1])("rejects impossible values: %s", (value) => {
    expect(() => compareMeasurement(value, 1)).toThrow();
    expect(() => compareMeasurement(1, value)).toThrow();
    expect(() => record({ observedHit: value })).toThrow();
  });
  it("derives DPS and attack frequency from totals and duration instead of hit × guessed rate", () => {
    const summary = summarizeMeasurement(
      record({
        category: "dps",
        observedHit: null,
        totalDamage: 98765,
        durationSeconds: 10.5,
        eventCount: 26,
        prediction: {
          value: 9000,
          unit: "damage/s",
          source: "engine",
          independent: true,
        },
      }),
    );
    expect(summary.observed).toBeCloseTo(98765 / 10.5);
    expect(summary.eventsPerSecond).toBeCloseTo(26 / 10.5);
  });
  it("derives proc chance and Wilson confidence interval from eligible trials only", () => {
    const summary = summarizeMeasurement(
      record({
        category: "proc-chance",
        observedHit: null,
        eligibleTrials: 100,
        procCount: 10,
        prediction: {
          value: 10,
          unit: "percent",
          source: "tooltip",
          independent: true,
        },
      }),
    );
    expect(summary.observed).toBe(10);
    expect(summary.interval?.low).toBeCloseTo(5.522913706, 6);
    expect(summary.interval?.high).toBeCloseTo(17.43656615, 6);
    expect(wilsonInterval(0, 10).high).toBeGreaterThan(0);
    expect(wilsonInterval(10, 10).low).toBeLessThan(100);
  });
  it("derives actual buff uptime without a binomial confidence claim", () => {
    const summary = summarizeMeasurement(
      record({
        category: "buff-uptime",
        observedHit: null,
        buffSeconds: 23.5,
        durationSeconds: 60,
        prediction: {
          value: 50,
          unit: "percent",
          source: "hypothesis",
          independent: true,
        },
      }),
    );
    expect(summary.observed).toBeCloseTo((23.5 / 60) * 100);
    expect(summary.interval).toBeNull();
  });
  it.each([
    {
      category: "dps",
      totalDamage: 10,
      durationSeconds: 0,
      prediction: {
        value: 10,
        unit: "damage/s",
        source: "x",
        independent: true,
      },
    },
    {
      category: "proc-chance",
      eligibleTrials: 20,
      procCount: 21,
      prediction: {
        value: 10,
        unit: "percent",
        source: "x",
        independent: true,
      },
    },
    {
      category: "proc-chance",
      eligibleTrials: 0,
      procCount: 0,
      prediction: {
        value: 10,
        unit: "percent",
        source: "x",
        independent: true,
      },
    },
    {
      category: "proc-chance",
      eligibleTrials: 20.5,
      procCount: 2,
      prediction: {
        value: 10,
        unit: "percent",
        source: "x",
        independent: true,
      },
    },
    {
      category: "buff-uptime",
      durationSeconds: 10,
      buffSeconds: 11,
      prediction: {
        value: 10,
        unit: "percent",
        source: "x",
        independent: true,
      },
    },
    { sampleCount: 0 },
    { observedHit: null },
    {
      category: "dps",
      totalDamage: 1e15,
      durationSeconds: 1e-320,
      prediction: {
        value: 10,
        unit: "damage/s",
        source: "x",
        independent: true,
      },
    },
    { category: "skill", skillId: null },
    { skillLevel: 5, skillId: null },
  ] as Partial<CalibrationRecord>[])(
    "rejects incomplete or impossible trials: %j",
    (values) => expect(() => record(values)).toThrow(),
  );
  it("rejects inconsistent prediction units and non-finite values inside a snapshot", () => {
    expect(() =>
      record({
        prediction: {
          value: 100,
          unit: "percent",
          source: "x",
          independent: true,
        },
      }),
    ).toThrow();
    const build = defaultBuild();
    build.stats.patk = Infinity;
    expect(() => record({ buildSnapshot: build })).toThrow();
    expect(() =>
      record({
        target: {
          id: "different",
          name: "x",
          element: "x",
          race: "x",
          size: "Small",
        },
      }),
    ).toThrow();
  });
  it("does not leak numeric overflow from ratios and errors even for extremely small finite inputs", () => {
    expect(compareMeasurement(1e15, 1e-320).ratio).toBeNull();
    expect(compareMeasurement(1e-320, 1e15).errorPercent).toBeNull();
  });
});
describe("local evidence snapshots and migration", () => {
  it("copies a validated build without retaining mutable references or importing unknown fields", () => {
    const build = defaultBuild();
    const catalog = {
      targets: [
        {
          id: build.targetId,
          name: "Target",
          element: "Ghost",
          race: "Formless",
          size: "Large",
        },
      ],
    } as Catalog;
    const context = calibrationContext(build, catalog);
    build.stats.dex = 1;
    expect(context.buildSnapshot.stats.dex).toBe(8000);
    expect(
      parseCalibrationRecord({ ...record(), unwanted: "discard" }),
    ).not.toHaveProperty("unwanted");
  });
  it("migrates a draft record array using the full validator and rejects unknown versions", () => {
    const r = record();
    expect(parseCalibrationStore([r])).toEqual({ version: 1, records: [r] });
    expect(() => parseCalibrationStore({ version: 2, records: [r] })).toThrow();
    expect(() => parseCalibrationStore([{}])).toThrow();
  });
  it("merges identical records once and refuses conflicts or duplicate imported ids", () => {
    const r = record();
    expect(mergeCalibration([r], [r])).toHaveLength(1);
    expect(() => mergeCalibration([r], [record({ observedHit: 90 })])).toThrow(
      /รหัสซ้ำ/,
    );
    expect(() =>
      parseCalibrationStore({ version: 1, records: [r, r] }),
    ).toThrow(/รหัสบันทึกซ้ำ/);
  });
  it("flags measured bird damage as a circular comparison and leaves unsupported exact Precision hits unavailable", () => {
    const build = defaultBuild();
    const result = {
      criticalHit: 100,
      dps: 50,
      components: [
        {
          name: "Falcon / Hawk",
          hit: 15,
          source: "ดาเมจที่วัดเอง + chance ที่ตั้ง",
        },
      ],
    } as DamageResult;
    expect(suggestedPrediction("falcon", build, result).independent).toBe(
      false,
    );
    expect(suggestedPrediction("falcon", build, result).value).toBe(15);
    expect(
      suggestedPrediction("precision-crit", build, result).value,
    ).toBeNull();
    expect(
      suggestedPrediction("normal-noncrit", build, result).value,
    ).toBeNull();
    expect(suggestedPrediction("normal-crit", build, result).value).toBe(100);
    expect(
      suggestedPrediction("normal-crit", build, result, "activation").value,
    ).toBeNull();
  });
});
describe("Precision hit prediction", () => {
  it("uses the critical arrow damage rather than the hit averaged over critical probability", () => {
    const result = {components:[{id:"precision",hit:25,criticalHit:100,source:"tooltip"}]} as DamageResult;
    expect(suggestedPrediction("precision-crit",defaultBuild(),result).value).toBe(100);
  });
});
describe("measurement CSV and JSON interchange", () => {
  it("round trips quotes, commas, newlines, Thai, and the complete frozen build", () => {
    const r = record({
      label: 'ทดสอบ, "ธนู"',
      notes: "บัฟหนึ่ง\r\nบัฟสอง, เพิ่ม DEX",
      evidence: "ภาพ 1.png",
    });
    expect(
      importCalibration(exportCalibration([r], "csv"), "csv").records,
    ).toEqual([r]);
    expect(
      importCalibration(exportCalibration([r], "json"), "json").records,
    ).toEqual([r]);
  });
  it.each([
    '=HYPERLINK("https://example.test")',
    " +SUM(1,2)",
    "\t@command",
    "-5+3",
    "'original",
  ])(
    "neutralizes formula-leading text and restores exact text on import: %s",
    (payload) => {
      const r = record({ label: payload, notes: payload, patch: payload });
      const csv = exportCalibration([r], "csv");
      const row = parseCsv(csv)[1];
      expect(row[3]).toBe(`'${payload}`);
      expect(row[10]).toBe(`'${payload}`);
      expect(importCalibration(csv, "csv").records[0]).toEqual(r);
    },
  );
  it("rejects malformed quoting, changed headers and invalid embedded record payloads", () => {
    expect(() => parseCsv('"open')).toThrow();
    expect(() => parseCsv('"closed"extra')).toThrow();
    expect(() => importCalibration("id,damage\n1,100", "csv")).toThrow(
      /หัวตาราง/,
    );
    const csv = exportCalibration([record()], "csv");
    expect(() =>
      importCalibration(csv.replace('"category"', '"different"'), "csv"),
    ).toThrow();
    expect(() =>
      importCalibration('{"version":1,"records":[{}]}', "json"),
    ).toThrow();
  });
});
