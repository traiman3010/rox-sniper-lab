import { z } from "zod";
import { parseBuild } from "./storage";
import type { Build, Catalog, DamageResult } from "./types";

export const CALIBRATION_KEY = "rox-calibration-v1";
export const CALIBRATION_LIMIT = 500;
export const measurementCategories = [
  "normal-crit",
  "normal-noncrit",
  "precision-crit",
  "precision-noncrit",
  "falcon",
  "wolf",
  "skill",
  "proc-hit",
  "dps",
  "proc-chance",
  "buff-uptime",
] as const;
export type MeasurementCategory = (typeof measurementCategories)[number];
export type MeasurementUnit = "damage/hit" | "damage/s" | "percent";
export const categoryLabels: Record<MeasurementCategory, string> = {
  "normal-crit": "โจมตีธรรมดา · คริ",
  "normal-noncrit": "โจมตีธรรมดา · ไม่คริ",
  "precision-crit": "Precision Shot · คริ",
  "precision-noncrit": "Precision Shot · ไม่คริ",
  falcon: "นก / Hawk",
  wolf: "หมาป่า",
  skill: "สกิลที่ระบุ",
  "proc-hit": "ดาเมจ proc / เอฟเฟกต์",
  dps: "DPS รวม",
  "proc-chance": "โอกาส proc",
  "buff-uptime": "เวลาที่บัฟทำงาน",
};
export const testGuides: Record<MeasurementCategory, string> = {
  "normal-crit":
    "แยกฮิตคริธรรมดาออกจาก Precision และดาเมจเสริม บันทึกสแต็ก/บัฟที่ทำงานขณะวัด ใช้ตรวจตัวคูณ ATK, Crit, ธาตุ และขนาดทีละก้อน",
  "normal-noncrit":
    "แยกเฉพาะฮิตไม่คริ โดยคงเป้าหมายและบัฟเดิม ค่าที่กรอกเป็นฮิตไม่คริในบิลด์เป็นข้อมูลวัดอยู่แล้ว การเทียบกับค่านั้นไม่ยืนยันสูตรใหม่",
  "precision-crit":
    "แยกคริจาก Precision Shot ระบุว่าตัวเลขที่อ่านเป็นหนึ่งลูกหรือรวมหนึ่งครั้งยิง ใช้ตรวจว่าโบนัสโจมตีธรรมดาและเอฟเฟกต์การ์ดใช้กับ Precision หรือไม่",
  "precision-noncrit":
    "แยกฮิตไม่คริจาก Precision ระบุจำนวนลูกต่อครั้งยิง และเปิดเอฟเฟกต์ที่จะตรวจทีละชนิด",
  falcon:
    "แยกหนึ่งตัวเลขของนกออกจากผลรวมหลายฮิต ระบุสกิลและเลเวล ทดสอบเปลี่ยน DEX / INT หรือโบนัสธาตุทีละอย่างเพื่อหาว่าสูตรนกรับส่วนไหน",
  wolf: "แยกดาเมจหมาป่าจากการยิง ระบุ HP เป้าหมายและสถานะ execute ทดสอบก่อนและหลังเข้าเงื่อนไขด้วยบิลด์เดิม",
  skill:
    "ระบุ Skill ID / เลเวลและหนึ่งฮิตหรือหนึ่งครั้งร่าย บันทึกช่วงบัฟให้ตรงกัน เปลี่ยนสเตตัสทีละตัวเพื่อแยกตัวคูณสกิล",
  "proc-hit":
    "ระบุชื่อเอฟเฟกต์และเงื่อนไขการเกิด เปิดการ์ดหรือเอฟเฟกต์ที่จะตรวจทีละอย่าง แยกดาเมจนี้จากฮิตที่เป็นตัวทริกเกอร์",
  dps: "ใช้ช่วงเวลาที่กำหนดเดียวกัน เก็บดาเมจรวมและเวลาจริง รวมช่วงเริ่มสะสมบัฟหรือช่วงคงที่ให้ชัด และนับจำนวนการโจมตีเพื่อเทียบความถี่",
  "proc-chance":
    "นับเฉพาะเหตุการณ์ที่มีสิทธิ์สุ่ม เช่น ตัดช่วงคูลดาวน์ภายในออก ระบุหน่วยเป็นต่อหนึ่งลูก ต่อหนึ่งครั้งยิง หรือต่อหนึ่งสกิล ห้ามใช้จำนวนลูกแทนจำนวนครั้งยิงโดยไม่ตรวจ",
  "buff-uptime":
    "จับเวลาที่บัฟทำงานรวมในช่วงทดสอบจริง โดยนับช่วงซ้อนเพียงครั้งเดียว ใช้ตรวจ uptime และจุดเริ่มคูลดาวน์ ไม่ใช้จำนวนครั้งติดคูณระยะเวลาหากมีการรีเฟรชบัฟ",
};

const bounded = z.number().finite().min(0).max(1e15);
const seconds = z
  .number()
  .finite()
  .min(0)
  .max(86400 * 365);
const count = z.number().int().min(0).max(1e9);
const optionalValue = bounded.nullable().default(null);
const optionalCount = count.nullable().default(null);
const optionalSeconds = seconds.nullable().default(null);
const predictionSchema = z.object({
  value: optionalValue,
  unit: z.enum(["damage/hit", "damage/s", "percent"]),
  source: z.string().max(1500),
  independent: z.boolean(),
});
const recordSchema = z
  .object({
    version: z.literal(1),
    id: z.string().min(1).max(100),
    recordedAt: z.string().datetime({ offset: true }),
    patch: z.string().min(1).max(100),
    label: z.string().min(1).max(200),
    category: z.enum(measurementCategories),
    skillId: count.nullable().default(null),
    skillLevel: count.max(100).nullable().default(null),
    countUnit: z.enum([
      "individual-hit",
      "activation",
      "normal-attack",
      "skill-cast",
      "eligible-event",
    ]),
    observedHit: optionalValue,
    totalDamage: optionalValue,
    durationSeconds: optionalSeconds,
    sampleCount: optionalCount,
    eventCount: optionalCount,
    procCount: optionalCount,
    eligibleTrials: optionalCount,
    buffSeconds: optionalSeconds,
    prediction: predictionSchema,
    notes: z.string().max(5000).default(""),
    hypothesis: z.string().max(1500).default(""),
    evidence: z.string().max(1000).default(""),
    target: z.object({
      id: z.string().max(200),
      name: z.string().max(200),
      element: z.string().max(50),
      race: z.string().max(50),
      size: z.string().max(30),
    }),
    buildSnapshot: z.unknown().transform((value) => parseBuild(value)),
    engineWarnings: z.array(z.string().max(3000)).max(300).default([]),
  })
  .superRefine((r, ctx) => {
    const fail = (message: string, key: string) =>
      ctx.addIssue({ code: "custom", message, path: [key] });
    const hit = !["dps", "proc-chance", "buff-uptime"].includes(r.category);
    if (hit && r.observedHit === null)
      fail("กรอกดาเมจฮิตที่วัดได้", "observedHit");
    if (r.sampleCount !== null && r.sampleCount < 1)
      fail("จำนวนตัวอย่างฮิตต้องมากกว่า 0", "sampleCount");
    if (r.category === "dps" && (r.totalDamage === null || !r.durationSeconds))
      fail("DPS ต้องมีดาเมจรวมและเวลาทดสอบมากกว่า 0", "durationSeconds");
    if (
      r.category === "dps" &&
      r.totalDamage !== null &&
      r.durationSeconds !== null &&
      r.durationSeconds > 0 &&
      !Number.isFinite(r.totalDamage / r.durationSeconds)
    )
      fail("ดาเมจรวม/เวลาทดสอบให้ผลลัพธ์ใหญ่เกินช่วงตัวเลข", "durationSeconds");
    if (r.category === "proc-chance") {
      if (r.procCount === null || !r.eligibleTrials)
        fail(
          "กรอกจำนวน proc และเหตุการณ์ที่สุ่มได้มากกว่า 0",
          "eligibleTrials",
        );
      else if (r.procCount > r.eligibleTrials)
        fail("จำนวน proc มากกว่าเหตุการณ์ที่สุ่มได้", "procCount");
    }
    if (r.category === "buff-uptime") {
      if (r.buffSeconds === null || !r.durationSeconds)
        fail("กรอกเวลาที่บัฟทำงานและเวลาทดสอบมากกว่า 0", "durationSeconds");
      else if (r.buffSeconds > r.durationSeconds)
        fail("เวลาบัฟมากกว่าเวลาทดสอบ", "buffSeconds");
    }
    if (r.prediction.unit !== measurementUnit(r.category))
      fail("หน่วย prediction ไม่ตรงกับสิ่งที่วัด", "prediction");
    if (
      r.prediction.unit === "percent" &&
      r.prediction.value !== null &&
      r.prediction.value > 100
    )
      fail("prediction เปอร์เซ็นต์ต้องไม่เกิน 100", "prediction");
    if (r.target.id !== r.buildSnapshot.targetId)
      fail("เป้าหมายไม่ตรงกับบิลด์ที่บันทึก", "target");
    if (r.category === "skill" && r.skillId === null)
      fail("การทดสอบสกิลต้องระบุ Skill ID", "skillId");
    if (r.skillLevel !== null && r.skillId === null)
      fail("กรอกเลเวลสกิลได้เมื่อระบุสกิลแล้ว", "skillLevel");
  });

export type CalibrationRecord = z.output<typeof recordSchema>;
export interface CalibrationStore {
  version: 1;
  records: CalibrationRecord[];
}
export type CalibrationPrediction = z.output<typeof predictionSchema>;

export function measurementUnit(
  category: MeasurementCategory,
): MeasurementUnit {
  return category === "dps"
    ? "damage/s"
    : category === "proc-chance" || category === "buff-uptime"
      ? "percent"
      : "damage/hit";
}
export function parseCalibrationRecord(value: unknown): CalibrationRecord {
  return recordSchema.parse(value);
}
export function parseCalibrationStore(value: unknown): CalibrationStore {
  // Early local drafts used a bare array; validation is identical after migration.
  const envelope = Array.isArray(value)
    ? { version: 1, records: value }
    : value;
  const parsed = z
    .object({
      version: z.literal(1),
      records: z.array(recordSchema).max(CALIBRATION_LIMIT),
    })
    .parse(envelope);
  if (new Set(parsed.records.map((r) => r.id)).size !== parsed.records.length)
    throw Error("รหัสบันทึกซ้ำในไฟล์");
  return parsed;
}
export function importCalibration(
  text: string,
  format: "json" | "csv",
): CalibrationStore {
  if (text.length > 20_000_000) throw Error("ไฟล์ใหญ่เกิน 20 MB");
  if (format === "json") return parseCalibrationStore(JSON.parse(text));
  const rows = parseCsv(text);
  if (!rows.length) throw Error("CSV ไม่มีข้อมูล");
  const header = rows[0];
  if (
    header.length !== csvColumns.length ||
    header.some((v, i) => v !== csvColumns[i])
  )
    throw Error("หัวตาราง CSV ไม่ตรงกับไฟล์ส่งออกของหน้านี้");
  const records = rows.slice(1).map((row) => {
    if (row.length !== header.length) throw Error("จำนวนคอลัมน์ CSV ไม่ครบ");
    const values = Object.fromEntries(
      header.map((key, i) => [key, csvRestore(row[i])]),
    );
    return JSON.parse(values.record_json);
  });
  return parseCalibrationStore({ version: 1, records });
}
export function mergeCalibration(
  existing: CalibrationRecord[],
  incoming: CalibrationRecord[],
): CalibrationRecord[] {
  const byId = new Map(existing.map((r) => [r.id, r]));
  for (const record of incoming) {
    const old = byId.get(record.id);
    if (old && JSON.stringify(old) !== JSON.stringify(record))
      throw Error(
        "พบรหัสซ้ำแต่ข้อมูลต่างกัน การนำเข้าถูกยกเลิกเพื่อรักษาบันทึกเดิม",
      );
    byId.set(record.id, record);
  }
  const records = [...byId.values()];
  return parseCalibrationStore({ version: 1, records }).records;
}

export function compareMeasurement(observed: number, predicted: number | null) {
  if (
    !Number.isFinite(observed) ||
    observed < 0 ||
    (predicted !== null && (!Number.isFinite(predicted) || predicted < 0))
  )
    throw Error("ดาเมจต้องเป็นเลขจำกัดและไม่ติดลบ");
  const finite = (value: number | null) =>
    value !== null && Number.isFinite(value) ? value : null;
  return {
    ratio: finite(
      predicted !== null && predicted > 0 ? observed / predicted : null,
    ),
    difference: predicted === null ? null : predicted - observed,
    errorPercent: finite(
      predicted === null
        ? null
        : observed > 0
          ? ((predicted - observed) / observed) * 100
          : predicted === 0
            ? 0
            : null,
    ),
  };
}
export function wilsonInterval(successes: number, trials: number) {
  if (
    !Number.isInteger(trials) ||
    trials <= 0 ||
    !Number.isInteger(successes) ||
    successes < 0 ||
    successes > trials
  )
    throw Error("จำนวนครั้งสำเร็จ/จำนวนทดลองไม่ถูกต้อง");
  const zScore = 1.959963984540054;
  const p = successes / trials,
    z2 = zScore * zScore;
  const denominator = 1 + z2 / trials;
  const center = (p + z2 / (2 * trials)) / denominator;
  const half =
    (zScore * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) /
    denominator;
  return {
    low: Math.max(0, center - half) * 100,
    high: Math.min(1, center + half) * 100,
  };
}
export function summarizeMeasurement(input: CalibrationRecord) {
  const r = parseCalibrationRecord(input);
  const observed =
    r.category === "dps"
      ? r.totalDamage! / r.durationSeconds!
      : r.category === "proc-chance"
        ? (r.procCount! / r.eligibleTrials!) * 100
        : r.category === "buff-uptime"
          ? (r.buffSeconds! / r.durationSeconds!) * 100
          : r.observedHit!;
  return {
    observed,
    ...compareMeasurement(observed, r.prediction.value),
    interval:
      r.category === "proc-chance"
        ? wilsonInterval(r.procCount!, r.eligibleTrials!)
        : null,
    eventsPerSecond:
      r.eventCount !== null &&
      r.durationSeconds !== null &&
      r.durationSeconds > 0 &&
      Number.isFinite(r.eventCount / r.durationSeconds)
        ? r.eventCount / r.durationSeconds
        : null,
  };
}

export function suggestedPrediction(
  category: MeasurementCategory,
  build: Build,
  result: DamageResult,
  countUnit: CalibrationRecord["countUnit"] = "individual-hit",
): CalibrationPrediction {
  const base: CalibrationPrediction = {
    value: null,
    unit: measurementUnit(category),
    source: "ยังไม่มี prediction ที่แยกหน่วยตรงกับการทดสอบนี้",
    independent: false,
  };
  if (
    measurementUnit(category) === "damage/hit" &&
    countUnit !== "individual-hit"
  )
    return {
      ...base,
      source:
        "หน่วยผลวัดเป็นผลรวม/หนึ่งครั้งทำงาน แต่สูตรฮิตของเว็บยังไม่แยกจำนวนลูกให้ตรงหน่วยนี้ กรุณากรอก prediction ของหน่วยเดียวกัน",
    };
  if (category === "normal-crit")
    return {
      ...base,
      value: result.criticalHit,
      independent: true,
      source: "สูตรฮิตคริของบิลด์ปัจจุบัน; ตรวจบัฟและสแต็กให้ตรงช่วงวัด",
    };
  if (category === "normal-noncrit")
    return {
      ...base,
      value: build.stats.nonCritHit || null,
      source: "ฮิตไม่คริที่กรอกเองในบิลด์ จึงเป็นการเทียบข้อมูลวัดกับข้อมูลวัด",
    };
  if (category === "dps")
    return {
      ...base,
      value: result.dps,
      independent: !result.components.some((c) =>
        /วัดเอง|กำหนดเอง/.test(c.source),
      ),
      source: "DPS รวมตามสูตรและสมมติฐานความถี่ของบิลด์ปัจจุบัน",
    };
  if (category === "precision-crit") {
    const packet = result.components.find((c) => c.id === "precision");
    if (packet?.criticalHit !== undefined) return {...base,value:packet.criticalHit,independent:true,source:"Precision ต่อลูกที่คริ · โมเดล tooltip ทดลอง; ไม่ใช่ดาเมจเฉลี่ยรวมโอกาสคริ"};
  }
  if (category === "falcon" || category === "wolf") {
    const component = result.components.find((c) =>
      category === "falcon"
        ? /Falcon|Hawk|นก/i.test(c.name)
        : /Wolf|Warg|หมาป่า/i.test(c.name),
    );
    if (component)
      return {
        ...base,
        value: component.hit,
        independent:
          category === "falcon"
            ? build.combat.falconModel === "client"
            : build.combat.wolfModel === "client",
        source: `${component.source}; ตรวจให้แน่ใจว่าผลวัดหนึ่งตัวเลขตรงกับหน่วยดาเมจ component ไม่ใช่ผลรวมหลายฮิต`,
      };
  }
  return base;
}
export function calibrationContext(build: Build, catalog: Catalog) {
  const target = catalog.targets.find((t) => t.id === build.targetId);
  if (!target) throw Error("ไม่พบเป้าหมายในฐานข้อมูล");
  return {
    buildSnapshot: parseBuild(build),
    target: {
      id: target.id,
      name: target.name,
      element: target.element,
      race: target.race,
      size: build.targetSizeOverride ?? target.size,
    },
  };
}

const csvColumns = [
  "id",
  "recorded_at",
  "patch",
  "label",
  "category",
  "unit",
  "observed",
  "predicted",
  "error_percent",
  "target",
  "notes",
  "record_json",
];
function csvSafe(value: string) {
  return /^[\s\u0000-\u001f]*[=+\-@]/.test(value) || value.startsWith("'")
    ? `'${value}`
    : value;
}
function csvRestore(value: string) {
  return value.startsWith("'") &&
    (/^[\s\u0000-\u001f]*[=+\-@]/.test(value.slice(1)) ||
      value.slice(1).startsWith("'"))
    ? value.slice(1)
    : value;
}
function csvCell(value: string | number | null) {
  const safe = csvSafe(value === null ? "" : String(value));
  return `"${safe.replaceAll('"', '""')}"`;
}
export function exportCalibration(
  records: CalibrationRecord[],
  format: "json" | "csv",
) {
  const store = parseCalibrationStore({ version: 1, records });
  if (format === "json") return JSON.stringify(store, null, 2);
  const rows = store.records.map((r) => {
    const summary = summarizeMeasurement(r);
    return [
      r.id,
      r.recordedAt,
      r.patch,
      r.label,
      r.category,
      r.prediction.unit,
      summary.observed,
      r.prediction.value,
      summary.errorPercent,
      r.target.name,
      r.notes,
      JSON.stringify(r),
    ];
  });
  return (
    "\uFEFF" +
    [csvColumns, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")
  );
}
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [],
    row: string[] = [];
  let field = "",
    quoted = false,
    closedQuote = false;
  const finishField = () => {
    row.push(field);
    field = "";
    closedQuote = false;
  };
  const finishRow = () => {
    finishField();
    if (row.some((v) => v !== "")) rows.push([...row]);
    row.length = 0;
  };
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else field += char;
    } else if (char === ",") finishField();
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      finishRow();
    } else if (char === '"' && field === "" && !closedQuote) quoted = true;
    else if (char === '"' || closedQuote)
      throw Error("รูปแบบ quote ใน CSV ไม่ถูกต้อง");
    else field += char;
  }
  if (quoted) throw Error("CSV มี quote ที่ไม่ปิด");
  if (field || row.length || closedQuote) finishRow();
  return rows;
}
