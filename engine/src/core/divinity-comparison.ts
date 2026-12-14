import { z } from "zod";
import { emptyDelta } from "./model";
import { calculate } from "./damage";
import type { Build, Catalog, Delta, Localized } from "./types";

export interface RuneAttribute {
  attrId: number;
  rawValue: number;
  name: Localized;
  isPercentage: boolean;
  unit: string;
  displayValue?: number;
  displayMultiplier?: number;
}
export interface DivinityCatalog {
  schemaVersion: number;
  baseline: string;
  types: {
    id: number;
    part: number;
    quality: number;
    name: Localized;
    lightId: number;
    labelNum: number;
    deputyAttributePoolId?: number;
    labelRandomPoolId?: number;
  }[];
  labelPools?: { id: number; labelId: number; poolId: number }[];
  mainAttributes: {
    id: number;
    part: number;
    quality: number;
    runeLevel: number;
    attributes: RuneAttribute[];
  }[];
  deputyAttributes: {
    id: number;
    poolId: number;
    attributes: RuneAttribute[];
  }[];
  labels: {
    id: number;
    name: Localized;
    groupId: number;
    description: Localized;
    levels: {
      id: number;
      needRuneLevel: number;
      needRuneQuality: number;
      skillId: number;
      description: Localized;
    }[];
  }[];
  suits: {
    id: number;
    groupId: number;
    needNum: number;
    name: Localized;
    groupName?: Localized;
    description: Localized;
  }[];
  lights: {
    id: number;
    skillId: number;
    name: Localized;
    tooltip: Localized;
    lockedTooltip: Localized;
    activeTooltip?: Localized;
  }[];
  review?: unknown;
}
export const runeContribution = () => ({
  ...emptyDelta(),
  int: 0,
  critRate: 0,
  neutralEnhance: 0,
});
export type RuneContribution = ReturnType<typeof runeContribution>;
const statSchema = z.object(
  Object.fromEntries(
    Object.keys(runeContribution()).map((k) => [
      k,
      z.number().finite().min(-1e9).max(1e12),
    ]),
  ),
);
const pieceSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(100),
  typeId: z.number().int().positive(),
  level: z.number().int().min(0).max(7),
  contribution: statSchema,
  verifiedStats: z.boolean(),
  labelIds: z.array(z.number().int().positive()).max(6),
  deputyIds: z.array(z.number().int().positive()).max(100).default([]),
  lightActivated: z.boolean(),
  flashUptime: z.number().finite().min(0).max(100).nullable(),
  attackRate: z.number().finite().min(0).max(1000).nullable(),
  note: z.string().max(2000),
});
const storeSchema = z.object({
  version: z.literal(1),
  baseline: z.string().max(100).default("4.2.5.260928.2"),
  currentId: z.string().max(100).nullable(),
  panelIncludesCurrent: z.boolean(),
  pieces: z.array(pieceSchema).max(200),
});
export interface OwnedRune {
  id: string;
  name: string;
  typeId: number;
  level: number;
  contribution: RuneContribution;
  verifiedStats: boolean;
  labelIds: number[];
  deputyIds: number[];
  lightActivated: boolean;
  flashUptime: number | null;
  attackRate: number | null;
  note: string;
}
export interface RuneStore {
  version: 1;
  baseline: string;
  currentId: string | null;
  panelIncludesCurrent: boolean;
  pieces: OwnedRune[];
}
export const emptyRuneStore = (): RuneStore => ({
  version: 1,
  baseline: "4.2.5.260928.2",
  currentId: null,
  panelIncludesCurrent: true,
  pieces: [],
});
export function parseRuneStore(value: unknown, c?: DivinityCatalog): RuneStore {
  const s = storeSchema.parse(value) as unknown as RuneStore;
  if (new Set(s.pieces.map((p) => p.id)).size !== s.pieces.length)
    throw Error("รหัสชิ้น Divinity ซ้ำ");
  if (s.currentId !== null && !s.pieces.some((p) => p.id === s.currentId))
    throw Error("ไม่พบชิ้นที่สวมอยู่");
  if (c && s.baseline !== c.baseline)
    throw Error("คลัง Divinity เป็นคนละแพตช์กับฐานข้อมูล");
  if (
    c &&
    s.pieces.some(
      (p) =>
        !c.types.some((t) => t.id === p.typeId) ||
        p.labelIds.some((id) => !c.labels.some((l) => l.id === id)) ||
        p.deputyIds.some(
          (id) =>
            !c.deputyAttributes.some(
              (a) =>
                a.id === id &&
                a.poolId ===
                  c.types.find((t) => t.id === p.typeId)?.deputyAttributePoolId,
            ),
        ),
    )
  )
    throw Error("ชนิด สเตตัสรอง หรือแท็ก Divinity ไม่ตรงฐานข้อมูล");
  if (
    c &&
    s.pieces.some(
      (p) =>
        p.labelIds.length >
          (c.types.find((t) => t.id === p.typeId)?.labelNum ?? 0) ||
        (c.labelPools &&
          p.labelIds.some(
            (id) =>
              !c.labelPools!.some(
                (pool) =>
                  pool.labelId === id &&
                  pool.poolId ===
                    c.types.find((t) => t.id === p.typeId)?.labelRandomPoolId,
              ),
          )),
    )
  )
    throw Error("แท็กไม่อยู่ในพูลของตำแหน่งหรือจำนวนเกินชนิดชิ้น");
  return s;
}
export function newOwnedRune(typeId: number, name: string): OwnedRune {
  return {
    id: crypto.randomUUID(),
    typeId,
    name,
    level: 7,
    contribution: runeContribution(),
    verifiedStats: false,
    labelIds: [],
    deputyIds: [],
    lightActivated: false,
    flashUptime: null,
    attackRate: null,
    note: "",
  };
}

/** Import a retained, decoded full RuneContainer snapshot, never a live account.
 * The caller must declare the source baseline. Updates alone are not snapshots.
 * int64 UIDs must be strings when outside JavaScript's safe integer range.
 */
export function importRuneContainer(
  value: unknown,
  c: DivinityCatalog,
  element: string,
): RuneStore {
  const uidSchema = z
    .union([
      z.string().regex(/^[1-9][0-9]{0,18}$/),
      z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    ])
    .transform(String)
    .refine((id) => BigInt(id) <= 9223372036854775807n, "UID เกิน int64");
  const rawRune = z
    .object({
      uid: uidSchema,
      staticId: z.number().int().positive().optional(),
      static_id: z.number().int().positive().optional(),
      level: z.number().int().min(0).max(7).default(0),
      deputyAttributeIds: z
        .array(z.number().int().positive())
        .max(100)
        .default([]),
      light: z.boolean().default(false),
      labels: z.array(z.number().int().positive()).max(6).default([]),
    })
    .refine(
      (r) => r.staticId !== undefined || r.static_id !== undefined,
      "ไม่พบ staticId",
    )
    .refine(
      (r) =>
        r.staticId === undefined ||
        r.static_id === undefined ||
        r.staticId === r.static_id,
      "staticId ไม่ตรงกัน",
    );
  const snapshot = z
    .object({
      format: z.literal("rox-rune-container-v1"),
      baseline: z.string(),
      container: z.object({ Runes: z.array(rawRune).min(1).max(200) }),
    })
    .parse(value);
  if (snapshot.baseline !== c.baseline)
    throw Error("RuneContainer เป็นคนละแพตช์กับฐานข้อมูล");
  const store = emptyRuneStore();
  store.baseline = snapshot.baseline;
  store.pieces = snapshot.container.Runes.map((r) => {
    const typeId = r.staticId ?? r.static_id!,
      type = c.types.find((t) => t.id === typeId);
    if (!type) throw Error(`ไม่พบชนิด Rune ${typeId}`);
    const piece: OwnedRune = {
      ...newOwnedRune(
        typeId,
        `${type.name.en} +${r.level} · ${r.uid.slice(-6)}`,
      ),
      id: `server:${r.uid}`,
      level: r.level,
      deputyIds: r.deputyAttributeIds,
      labelIds: r.labels,
      lightActivated: r.light,
      note: "นำเข้าจาก RuneContainer ที่เก็บไว้ · สเตตัสที่รองรับแปลงจาก client; ยังต้องตรวจโบนัสแท็ก/ชุดและค่าที่ไม่รองรับ",
    };
    return piece;
  });
  parseRuneStore(store, c);
  for (const p of store.pieces)
    p.contribution = sourceRuneContribution(c, p, element).contribution;
  return store;
}

/** Replace only the selected slot's static contribution in the full character panel.
 * Flat DEX is pre-Increase DEX, flat P.ATK is pre-ATK multiplier. This follows
 * the existing reference model and still needs an in-game swap calibration.
 */
export function replaceRuneStats(
  b: Build,
  old: OwnedRune | null,
  next: OwnedRune,
): Build {
  const base = structuredClone(b),
    a = old?.contribution ?? runeContribution(),
    n = next.contribution,
    s = base.stats;
  const dexPercent = s.increaseDex - a.increaseDex + n.increaseDex;
  if (s.increaseDex <= -100 || dexPercent <= -100)
    throw Error("Increase DEX หลังสลับไม่ถูกต้อง");
  const dexBase = s.dex / (1 + s.increaseDex / 100) - a.dex + n.dex;
  const dex = dexBase * (1 + dexPercent / 100);
  const multiplier = s.atkMultiplier + (n.atkPercent - a.atkPercent) / 100;
  if (multiplier <= 0 || dexBase < 0)
    throw Error("โบนัสชิ้นเดิมเกินสเตตัสฐาน หรือ ATK multiplier ไม่ถูกต้อง");
  const atkBase =
    s.patk / s.atkMultiplier - a.patk + n.patk + (dex - s.dex) * 10;
  if (atkBase < 0) throw Error("P.ATK ชิ้นเดิมเกินสเตตัสฐาน");
  s.patk = atkBase * multiplier;
  s.atkMultiplier = multiplier;
  s.dex = dex;
  s.increaseDex = dexPercent;
  const fields: Record<string, keyof Build["stats"]> = {
    int: "int",
    critRate: "critRate",
    critDamage: "critDamage",
    finalPhysicalBonus: "finalPhysicalBonus",
    elementEnhance: "elementEnhance",
    neutralEnhance: "neutralEnhance",
    sizeEnhance: "sizeEnhance",
    finalDamageBonus: "finalDamageBonus",
    physicalBonus: "physicalBonus",
    physicalBonusPercent: "physicalBonusPercent",
    bonusElement: "bonusElement",
    bonusRace: "bonusRace",
  };
  for (const [from, to] of Object.entries(fields))
    s[to] +=
      n[from as keyof RuneContribution] - a[from as keyof RuneContribution];
  if (
    Object.entries(s).some(
      ([k, v]) => !Number.isFinite(v) || (k !== "increaseDex" && v < 0),
    ) ||
    s.critRate > 100
  )
    throw Error("สเตตัสหลังสลับไม่ถูกต้อง ตรวจโบนัสชิ้นเดิมและโอกาสคริ");
  if (next.attackRate !== null) s.attackRate = next.attackRate;
  return base;
}
export interface RuneComparison {
  piece: OwnedRune;
  build: Build | null;
  criticalHit: number | null;
  normalDps: number | null;
  totalDps: number | null;
  deltaHitPercent: number | null;
  warnings: string[];
  error: string | null;
  complete: boolean;
}
export function compareOwnedRunes(
  b: Build,
  c: Catalog,
  runes: DivinityCatalog,
  store: RuneStore,
): RuneComparison[] {
  const reference = store.pieces.find((p) => p.id === store.currentId) ?? null;
  const referenceType = runes.types.find((t) => t.id === reference?.typeId);
  const rows = store.pieces.map((piece): RuneComparison => {
    const warnings: string[] = [];
    let complete = piece.verifiedStats;
    const type = runes.types.find((t) => t.id === piece.typeId);
    try {
      if (!type) throw Error("ไม่พบชนิด Divinity");
      if (store.baseline !== runes.baseline)
        throw Error("คลังชิ้นเป็นคนละแพตช์กับฐานข้อมูล");
      if (store.panelIncludesCurrent && !reference)
        throw Error("เลือกชิ้นที่สวมอยู่ เพื่อหักโบนัสเดิมออกก่อน");
      if (referenceType && type.part !== referenceType.part)
        throw Error("คนละตำแหน่งกับชิ้นที่ใช้เปรียบเทียบ");
      if (store.panelIncludesCurrent && !reference!.verifiedStats)
        throw Error("ยืนยันสเตตัสชิ้นเดิมให้ครบก่อน เพื่อไม่หักผิด");
      const next = replaceRuneStats(
        b,
        store.panelIncludesCurrent ? reference : null,
        piece,
      );
      next.flash.enabled = false;
      if (piece.lightActivated) {
        if (type.lightId === 1) {
          if (piece.flashUptime === null) {
            warnings.push(
              "ยังไม่รวม Flash: ต้องระบุ uptime ที่วัด หรือใช้หน้าจำลองแยก",
            );
            complete = false;
          } else
            next.flash = {
              ...next.flash,
              enabled: true,
              mode: "average",
              uptimeMode: "manual",
              uptime: piece.flashUptime,
            };
        } else {
          warnings.push(
            "Flash ของชนิดนี้ยังไม่มีโมเดลในหน้าจัดอันดับ: เปรียบเทียบเฉพาะสเตตัส",
          );
          complete = false;
        }
      }
      if (!piece.verifiedStats)
        warnings.push(
          "ยังไม่ยืนยันสเตตัสครบ: ตัวเลขเป็นการทดลอง ไม่ใช้ตัดสินชิ้นที่ดีที่สุด",
        );
      if (piece.labelIds.length) {
        warnings.push(
          "แท็กและโบนัสชุดแสดงจากแหล่งข้อมูล แต่ไม่เพิ่มอัตโนมัติ; ใส่โบนัสที่รองรับในสเตตัสของชิ้นและใช้ผลวัดสำหรับ proc",
        );
        complete = false;
      }
      if (piece.attackRate === null)
        warnings.push(
          "ใช้อัตรายิงจากบิลด์เดิม: โบนัส ASPD ต้องวัด attacks/s หลังสลับ",
        );
      if (
        (next.combat.falcon && next.combat.falconModel === "measured") ||
        (next.combat.wolf && next.combat.wolfModel === "measured") ||
        next.extraProcs.some((p) => p.enabled)
      )
        warnings.push(
          "ดาเมจนก/หมาป่า/ฮิตที่วัดเองยังคงค่าเดิม: DPS รวมยังไม่สะท้อนผลของการสลับครบ",
        );
      const result = calculate(next, c);
      return {
        piece,
        build: next,
        criticalHit: result.criticalHit,
        normalDps: result.components.find((p) => p.id === "normal")?.dps ?? 0,
        totalDps: result.dps,
        deltaHitPercent: null,
        warnings,
        error: null,
        complete,
      };
    } catch (e) {
      return {
        piece,
        build: null,
        criticalHit: null,
        normalDps: null,
        totalDps: null,
        deltaHitPercent: null,
        warnings,
        error: String(e),
        complete: false,
      };
    }
  });
  const referenceHit = rows.find(
    (r) => r.piece.id === store.currentId,
  )?.criticalHit;
  for (const row of rows)
    if (referenceHit && row.criticalHit !== null)
      row.deltaHitPercent = (row.criticalHit / referenceHit - 1) * 100;
  return rows.sort((a, b) => (b.criticalHit ?? -1) - (a.criticalHit ?? -1));
}

/** Map an individual source attribute only where this calculator supports it. */
export function runeAttributeContribution(
  a: RuneAttribute,
  element: string,
): Partial<RuneContribution> | null {
  const fixed: Record<number, keyof RuneContribution> = {
    4: "int",
    5: "dex",
    10: "patk",
    49: "atkPercent",
    22: "critDamage",
    19: "finalDamageBonus",
    71: "finalPhysicalBonus",
    301: "physicalBonus",
    309: "increaseDex",
    377: "physicalBonusPercent",
  };
  if (fixed[a.attrId])
    return { [fixed[a.attrId]]: a.rawValue * (a.isPercentage ? 100 : 1) };
  if (a.attrId === 146)
    return {
      neutralEnhance: a.rawValue * 100,
      ...(element === "Neutral" ? { elementEnhance: a.rawValue * 100 } : {}),
    };
  const elements = [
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
  if (
    a.attrId >= 146 &&
    a.attrId <= 155 &&
    element === elements[a.attrId - 146]
  )
    return { elementEnhance: a.rawValue * 100 };
  return null;
}

export function sourceRuneContribution(
  c: DivinityCatalog,
  p: OwnedRune,
  element: string,
) {
  const type = c.types.find((t) => t.id === p.typeId),
    contribution = runeContribution();
  const attributes = [
    ...(c.mainAttributes.find(
      (a) =>
        a.part === type?.part &&
        a.quality === type?.quality &&
        a.runeLevel === p.level,
    )?.attributes ?? []),
  ];
  for (const id of p.deputyIds) {
    const deputy = c.deputyAttributes.find(
      (d) => d.id === id && d.poolId === type?.deputyAttributePoolId,
    );
    if (!deputy) throw Error("สเตตัสรองไม่ตรงชนิดชิ้น");
    attributes.push(...deputy.attributes);
  }
  const unsupported: RuneAttribute[] = [];
  for (const attr of attributes) {
    const add = runeAttributeContribution(attr, element);
    if (!add) {
      unsupported.push(attr);
      continue;
    }
    for (const [key, value] of Object.entries(add))
      contribution[key as keyof RuneContribution] += value;
  }
  return { contribution, unsupported, attributes };
}

export function allowedRuneLabels(c: DivinityCatalog, typeId: number) {
  const type = c.types.find((t) => t.id === typeId);
  return c.labels.filter(
    (label) =>
      !c.labelPools ||
      c.labelPools.some(
        (pool) =>
          pool.labelId === label.id && pool.poolId === type?.labelRandomPoolId,
      ),
  );
}
