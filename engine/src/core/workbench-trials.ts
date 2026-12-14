import { z } from "zod";
import type { WorkbenchSettings, TrialChanges } from "./large-workbench";
import type { EnchantPick, EnchantOptions } from "./workbench-enchant";
const finite = z.number().finite();
const changes = z.object({
  finalDex: finite,
  finalInt: finite,
  finalAtk: finite,
  finalAtkPercent: finite.min(-99).max(100000),
  increaseAtkPoints: finite,
  crit: finite,
  neutral: finite,
  size: finite,
  race: finite,
  finalPhysical: finite,
  finalDamage: finite,
});
const settings = z.object({
  intIncreasePercent: finite.min(-99).max(10000).optional(),
  buffMode: z.enum(["sheet-average", "active"]).optional(),
  activeEffects: z.array(z.string().max(40)).max(12).optional(),
  targetId: z.string().max(120),
  element: z.string().max(30),
  attackRate: finite.min(0.1).max(20),
  falconChance: finite.min(0).max(100),
  natureChance: finite.min(0).max(100),
  wolfChance: finite.min(0).max(100),
  natureEnabled: z.boolean(),
  wolfEnabled: z.boolean(),
  shadowEnabled: z.boolean(),
  natureCooldown: finite.min(0).max(120),
  natureWeights: z.tuple([
    finite.positive().max(100),
    finite.positive().max(100),
    finite.positive().max(100),
  ]),
  aceStacks: finite.min(0).max(6),
  trueSight: z.boolean(),
  array: z.boolean(),
  buffsBoth: z.boolean(),
  improve: z.boolean().optional(),
  precision: z.boolean().optional(),
  spooky: z.boolean().optional(),
  spookyLevel: finite.int().min(0).max(5).optional(),
  precisionAttackRate: finite.positive().max(20).optional(),
  precisionCooldown: finite.min(10).max(300).optional(),
  targetPhysicalReduction: finite.min(0).max(1000).optional(),
});
const schema = z.object({
  version: z.literal(2),
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(100),
  source: z.string().max(120),
  characterUid: z.string().regex(/^\d+$/),
  uids: z.array(z.string().regex(/^\d+$/)).length(8),
  changes,
  settings,
  enchantPicks: z
    .array(
      z.object({
        slot: z.number().int().min(0).max(13),
        lines: z
          .array(
            z.object({
              id: z.number().int().min(0),
              level: z.number().int().min(0).max(50),
            }),
          )
          .length(3),
      }),
    )
    .max(10),
  enchantOptions: z.object({
    baseTier: z.number().int().min(0).max(10),
    autoTier: z.boolean(),
    trialTier: z.number().int().min(0).max(10),
    weaponWeight: finite.positive().max(10),
    otherWeight: finite.positive().max(10),
  }),
});
export interface WorkbenchTrial {
  version: 2;
  id: string;
  name: string;
  source: string;
  characterUid: string;
  uids: string[];
  changes: TrialChanges;
  settings: WorkbenchSettings;
  enchantPicks: EnchantPick[];
  enchantOptions: EnchantOptions;
}
export const TRIALS_KEY = "rox-large-workbench-trials-v2";
export function parseWorkbenchTrial(raw: unknown): WorkbenchTrial {
  const d = schema.parse(raw);
  if (new Set(d.uids).size !== 8) throw Error("Divinity UID ซ้ำ");
  return d;
}
export function readWorkbenchTrials(
  storage: Pick<Storage, "getItem">,
): WorkbenchTrial[] {
  const raw = storage.getItem(TRIALS_KEY);
  if (!raw) return [];
  if (raw.length > 2_000_000) throw Error("ชุดที่บันทึกใหญ่เกินขอบเขต");
  const payload = JSON.parse(raw);
  if (!Array.isArray(payload) || payload.length > 30)
    throw Error("คลังชุดทดลองไม่ถูกต้อง");
  const rows = payload.map(parseWorkbenchTrial);
  if (new Set(rows.map((r) => r.id)).size !== rows.length)
    throw Error("รหัสชุดทดลองซ้ำ");
  return rows;
}
