// Saved trials for the Sniper Lab. Stored under its own key on its own origin
// (127.0.0.1:5174), so the old app's localStorage on :5173 is never touched.
// Old v1/v2 exports from the Large Workbench can be imported.
import { z } from "zod";
import { parseWorkbenchTrial, type WorkbenchTrial } from "../core/workbench-trials";
import type { CardSwap } from "./cards";
import type { Side } from "./engine";
import type { Size } from "./presets";
import type { WorkbenchSettings } from "../core/large-workbench";

export const LAB_TRIALS_KEY = "rox-sniper-lab-trials-v1";
export const MAX_TRIALS = 100;

export interface LabTrial extends Omit<WorkbenchTrial, "version"> {
  version: 3;
  size: Size;
  cards: CardSwap[];
  savedAt: string;
  importedFrom?: string;
}
const cardSwaps = z
  .array(
    z.object({
      slot: z.number().int().min(0).max(20),
      position: z.number().int().min(0).max(8),
      id: z.number().int().min(0),
    }),
  )
  .max(40);
const extra = z.object({
  version: z.literal(3),
  size: z.enum(["Large", "Medium", "Small"]),
  cards: cardSwaps,
  savedAt: z.string().max(40),
  importedFrom: z.string().max(80).optional(),
});

export function parseLabTrial(raw: unknown): LabTrial {
  const r = raw as Record<string, unknown>;
  const e = extra.parse(r);
  const v2 = parseWorkbenchTrial({ ...r, version: 2 });
  return { ...v2, ...e };
}

export function readLabTrials(storage: Pick<Storage, "getItem">): LabTrial[] {
  const raw = storage.getItem(LAB_TRIALS_KEY);
  if (!raw) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw Error("คลังชุดทดลองไม่ถูกต้อง");
  return rows.map(parseLabTrial);
}
export function writeLabTrials(storage: Pick<Storage, "setItem">, rows: LabTrial[]) {
  if (rows.length > MAX_TRIALS) throw Error(`บันทึกได้สูงสุด ${MAX_TRIALS} ชุด`);
  storage.setItem(LAB_TRIALS_KEY, JSON.stringify(rows));
}

export const sideOf = (t: LabTrial): Side => ({
  uids: t.uids,
  changes: t.changes,
  enchantPicks: t.enchantPicks,
  enchantOptions: t.enchantOptions,
  cards: t.cards,
});

export function makeTrial(
  name: string,
  size: Size,
  source: string,
  characterUid: string,
  side: Side,
  settings: WorkbenchSettings,
  id: string = crypto.randomUUID(),
): LabTrial {
  return parseLabTrial({
    version: 3,
    id,
    name: name.trim().slice(0, 100) || "ชุดทดลอง",
    size,
    source,
    characterUid,
    uids: side.uids,
    changes: side.changes,
    settings,
    enchantPicks: side.enchantPicks,
    enchantOptions: side.enchantOptions,
    cards: side.cards,
    savedAt: new Date().toISOString(),
  });
}

/** Accepts: a Sniper Lab export, an old Large Workbench v2 export
 * ({format:"rox-large-workbench-v2", trial}), a bare v2 trial, or a v1 export. */
export function importTrials(
  raw: unknown,
  fallback: { settings: WorkbenchSettings; side: Side },
): LabTrial[] {
  const r = raw as Record<string, any>;
  if (r?.format === "rox-sniper-lab-trials-v1" && Array.isArray(r.trials))
    return r.trials.map(parseLabTrial);
  if (r?.version === 3) return [parseLabTrial(r)];
  const fromV2 = (t: unknown, label: string): LabTrial => {
    const v2 = parseWorkbenchTrial(t);
    return {
      ...v2,
      version: 3,
      size: "Large",
      cards: [],
      savedAt: new Date().toISOString(),
      importedFrom: label,
    };
  };
  if (r?.format === "rox-large-workbench-v2") {
    const out = [fromV2(r.trial, "rox-large-workbench-v2")];
    if (r.compareTrial) out.push(fromV2(r.compareTrial, "rox-large-workbench-v2 (ชุด A)"));
    return out;
  }
  if (r?.version === 2) return [fromV2(r, "workbench trial v2")];
  if (r?.format === "rox-large-workbench-v1")
    return [
      fromV2(
        {
          version: 2,
          id: crypto.randomUUID(),
          name: typeof r.name === "string" ? r.name.slice(0, 100) : "ชุดจาก v1",
          source: r.source,
          characterUid: r.characterUid,
          uids: r.uids,
          changes: r.changes,
          settings: { ...fallback.settings, ...r.settings },
          enchantPicks: fallback.side.enchantPicks,
          enchantOptions: fallback.side.enchantOptions,
        },
        "rox-large-workbench-v1",
      ),
    ];
  if (Array.isArray(r)) return r.flatMap((x) => importTrials(x, fallback));
  throw Error("ไม่รู้จักรูปแบบไฟล์ชุดทดลอง");
}
