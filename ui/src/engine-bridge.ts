// The only runtime import of the engine is engine-api.ts (via Vite alias).
// Stat projection lives in equipment-stats.ts; NO damage formulas here.
import type {
  BuildInput,
  Catalog,
  CombatEffects,
  CompareResult,
  DivinityData,
  EngineModule,
  ResolvedStats,
  SimResult,
} from "./types";
import { projectEquipmentStats } from "./equipment-stats";
import { withCapturedDivinity } from "./divinity";
import { parseOwnedInventory, type RawCharacter } from "./owned-inventory";
import { setCombat } from "./card-sets";

interface ApiBuild {
  job: number;
  baseStats: Record<string, number>;
  gear: [];
  shadow: { id: number; level: number }[];
  skills: Record<string, number>;
  autoBar: number[];
  buffs: string[];
  pet: null;
  spirit: { id: "spooky-lamp"; stars: number; period?: number } | null;
  attackRate: number;
  panelIncludes: { wargRider: boolean };
  patkBucket?: number;
  combat: CombatEffects;
}
interface ClaudeCatalog {
  targets: { id: string; name: string; level: number; size: string; element?: string; race?: string }[];
  shadows: { id: number }[];
}
export interface SpookyStarInfo {
  stars: number;
  buffPct: number;
  seconds: number;
  period: number;
  elegyCoef: number;
  elegyScale: number;
  elegyTicks: number;
  verified: { buffPct: string; seconds: string; period: string; elegy: string };
  source: string;
}
interface ClaudeApi {
  PRESET_ATTACK_RATE: number;
  ATTACK_RATE_CAP: number;
  spookyStar(stars: number): SpookyStarInfo;
  loadCatalog(): Promise<ClaudeCatalog>;
  resolveStats(b: ApiBuild, c: ClaudeCatalog): ResolvedStats;
  simulate(
    b: ApiBuild,
    t: { targetId: string },
    o: { seconds: number; stacks: "zero" | "full" | "timeline" },
    c: ClaudeCatalog,
  ): SimResult;
  compare(
    a: ApiBuild,
    b: ApiBuild,
    t: { targetId: string },
    o: { seconds: number; stacks: "zero" | "full" | "timeline" },
    c: ClaudeCatalog,
  ): CompareResult;
}
let api: ClaudeApi, engineCatalog: ClaudeCatalog;
const PRECISION = 1512009;
/** UI buff id -> engine buff id. Precision is an auto-bar skill, not a buff. */
const BUFF_IDS: Record<string, string> = {
  trueSight: "true-sight",
  improve: "improve-concentration",
  array: "elemental-arrow-array",
  spooky: "spooky-lamp",
};
/** Fallbacks used before the engine module has loaded (same values as engine). */
export const ATTACK_RATE_DEFAULT = 5.25;
export const ATTACK_RATE_MAX = 6;

/** Spooky Lamp star parameters from the engine (★4/★5 buff from game tooltips). */
export function spookyStarInfo(stars: number): SpookyStarInfo | null {
  return api ? api.spookyStar(stars) : null;
}

/** True Sight on Large (L5, 25 Oct) measured the P.ATK part as ×1.075 = (6.6 + 0.5) / 6.6;
 * the projection's multiplier anchor (7.636) is scaled to that bucket for timed P.ATK% effects. */
const BUCKET_CALIBRATION = 6.6 / 7.636;
const FAT_TIGER = [10101197, 10106128];
const NIAN_DAY = 10105089;
const FACEWORM_QUEEN = [10101168, 10104049, 10106105];
const TIME_HOLDER = 10101099;
const ACE_SHADOW = 15000230;
/** Cards whose in-combat effect the engine does model (see defaultCombat). */
export const EFFECT_CARD_IDS = [...FAT_TIGER, NIAN_DAY, ...FACEWORM_QUEEN, TIME_HOLDER];

/** In-combat effects from the gear when the build has no explicit choice (L3–L9 setup). */
export function defaultCombat(build: BuildInput, catalog: Catalog): CombatEffects {
  const cards = new Set(build.gear.flatMap((g) => g.cards.map((c) => c.id)));
  // Card sets follow the cards worn in the web (card-sets.ts); a broken set turns its effect off.
  const sets = setCombat(build, catalog);
  const item = (g: BuildInput["gear"][number]) => catalog.items.find((i) => i.id === g.itemId);
  const weapon = build.gear.find((g) => g.slot === "weapon");
  const vesper = build.gear.map(item).filter((i) => i?.family.startsWith("Vesper"));
  const weaponItem = weapon ? item(weapon) : undefined;
  const aceNode = build.shadow.some((s) => s.id === ACE_SHADOW && s.level > 0);
  return {
    tender: sets.tender || FAT_TIGER.every((id) => cards.has(id)),
    flash: !!build.divinity?.some((p) => p.part === 8 && p.light),
    spear: !!build.divinity?.some((p) => p.part === 1 && p.light),
    nian: cards.has(NIAN_DAY),
    faceworm: sets.faceworm || FACEWORM_QUEEN.every((id) => cards.has(id)),
    weaponRefine: weapon?.refine ?? 0,
    vesper: vesper.length >= 3,
    vesperLevel: vesper.length ? Math.min(...vesper.map((i) => i?.tier ?? 0)) : 0,
    mystic: !!weaponItem?.family.startsWith("Mystic Longbow"),
    mysticLevel: weaponItem?.tier ?? 0,
    alien: !!sets.alien,
    bossSet: sets.bossSet ?? "",
    bossSetEnhance: sets.bossSetEnhance ?? 0,
    cecil: !!sets.cecil,
    seeThrough: !!sets.seeThrough,
    // Owner, 8 Nov: most parties keep Eternal Chaos up, so both parts start on (switchable).
    eternalChaos: true,
    eternalChaosStat: 11714, // owner's caster INT (8 Nov); editable, the character keeps levelling
    eternalChaosShadow: true,
    eternalChaosShadowLevel: 4,
    eternalChaosTotal: 20, // own Lv.10 + partner Lv.10, or 15 + Ensemble Marionette Lv.5
    ace: aceNode ? (cards.has(TIME_HOLDER) ? "shadow+timeholder" : "shadow") : "none",
  };
}

function input(build: BuildInput, catalog: Catalog) {
  const projection = projectEquipmentStats(build, catalog);
  // The captured final panel already includes Warg Rider; the engine is told so
  // with panelIncludes instead of the old divide-by-1.5 adapter.
  const panel = { ...projection.panel };
  const attackRate = build.attackRate ?? api?.PRESET_ATTACK_RATE ?? ATTACK_RATE_DEFAULT;
  // Learned levels stay as captured. Every learned active skill is on the
  // auto bar except Precision, which follows the Precision checkbox.
  const autoBar = Object.entries(build.skills)
    .filter(([id, lv]) => lv > 0 && (+id !== PRECISION || build.buffs.includes("precision")))
    .map(([id]) => +id);
  const skills = {
    ...build.skills,
    [PRECISION]: build.skills[PRECISION] || (build.buffs.includes("precision") ? 10 : 0),
  };
  const buffs = build.buffs.filter((id) => id !== "precision").map((id) => BUFF_IDS[id] ?? id);
  const warnings = [
    ...projection.unsupported,
    `approx: สูตรชุดนี้เทียบกับการทดสอบตัวเปล่า; ยังไม่ได้ยืนยันผลทั้งชุด ${catalog.baseline.name}`,
    `ความเร็วยิง ${Math.min(attackRate, ATTACK_RATE_MAX)}/วิ (ตั้งได้ เพดาน ${ATTACK_RATE_MAX}/วิ); จำนวน proc เป็นค่าประมาณ`,
  ];
  if (buffs.length)
    warnings.push(
      "approx: True Sight (ยกเว้น P.ATK ที่ตรวจแล้ว), Improve และ Array คิดจากข้อความสกิล; Spooky ★4/★5 ตรวจในเกมแล้ว",
    );
  if (buffs.includes("true-sight"))
    warnings.push(
      `approx: True Sight +50% P.ATK เข้าถัง Increase P.ATK ${projection.atkBucket ? (projection.atkBucket * BUCKET_CALIBRATION).toFixed(2) : "(ไม่มี)"} (ปรับจาก L5 ×1.075)`,
    );
  const b: ApiBuild = {
    job: build.job,
    baseStats: panel,
    gear: [],
    shadow: build.shadow,
    skills,
    autoBar,
    buffs,
    pet: null,
    spirit: build.spirit ?? null,
    attackRate,
    panelIncludes: { wargRider: true },
    patkBucket: projection.atkBucket === undefined ? undefined : projection.atkBucket * BUCKET_CALIBRATION,
    combat: { ...defaultCombat(build, catalog), ...build.combat },
  };
  return { b, projection, warnings };
}
function labelled(result: SimResult, warnings: string[]): SimResult {
  return {
    ...result,
    warnings: [...new Set([...warnings, ...result.warnings])],
    sources: result.sources.map((s) => ({
      ...s,
      verified: s.verified === "exact" ? "approx" : s.verified,
    })),
  };
}

/**
 * Re-reads what the character owns (Divinity pieces, bag cards, Enchant library) after the sync
 * helper refreshed sniper-lab/data, without touching the baselines the browser keeps.
 */
export async function reloadOwned(c: Catalog): Promise<Pick<Catalog, "divinity" | "owned">> {
  const get = (f: string) =>
    fetch(`${import.meta.env.BASE_URL}data/${f}`, { cache: "no-store" }).then((r) => {
      if (!r.ok) throw Error(`โหลด ${f} ไม่สำเร็จ`);
      return r.json();
    });
  const [divinity, character] = (await Promise.all([get("divinity-ui.json"), get("local-character.json")])) as [
    DivinityData,
    RawCharacter,
  ];
  if (divinity?.format !== "divinity-ui-v1") throw Error("รูปแบบ divinity-ui.json ไม่ตรง");
  return { divinity, owned: parseOwnedInventory(character, { ...c, divinity }) };
}

export const engineBridge: EngineModule = {
  engineReady: true,
  async loadCatalog() {
    api = (await import("@engine-api")) as unknown as ClaudeApi;
    const [catalog, core, bosses, divinity, character] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}preview-catalog.json`).then((r) => {
        if (!r.ok) throw Error("โหลดแค็ตตาล็อกไม่สำเร็จ");
        return r.json() as Promise<Catalog>;
      }),
      api.loadCatalog(),
      fetch(`${import.meta.env.BASE_URL}data/boss-targets.json`).then((r) => {
        if (!r.ok) throw Error("โหลดรายการ MVP/MINI ไม่สำเร็จ");
        return r.json() as Promise<{
          targets: { id: string; kind: "MVP" | "MINI"; finalPdmgRed?: number }[];
        }>;
      }),
      // Optional: without it the Divinity section says the data is missing.
      fetch(`${import.meta.env.BASE_URL}data/divinity-ui.json`)
        .then((r) => (r.ok ? (r.json() as Promise<DivinityData>) : undefined))
        .catch(() => undefined),
      // Optional, read only: the Enchant library and bag cards for Best Build.
      fetch(`${import.meta.env.BASE_URL}data/local-character.json`)
        .then((r) => (r.ok ? (r.json() as Promise<RawCharacter>) : undefined))
        .catch(() => undefined),
    ]);
    if (divinity?.format === "divinity-ui-v1") {
      catalog.divinity = divinity;
      catalog.presets = catalog.presets?.map((p) => withCapturedDivinity(divinity, p));
      const large = catalog.presets?.find((p) => p.id === "Large");
      if (large && large.baseline.captured === catalog.baseline.captured)
        catalog.baseline = large.baseline;
    }
    if (character?.enchantLibrary || character?.bagCards) {
      try {
        catalog.owned = parseOwnedInventory(character, catalog);
      } catch {
        catalog.owned = undefined;
      }
    }
    engineCatalog = core;
    const kinds = new Map(
      bosses.targets
        .filter((t) => ["MVP", "MINI"].includes(t.kind))
        .map((t) => [t.id, t.kind]),
    );
    const reds = new Map(bosses.targets.map((t) => [t.id, t.finalPdmgRed]));
    catalog.targets = core.targets
      .filter((t) => kinds.has(t.id))
      .map((t) => ({
        id: t.id,
        name: `${t.name} Lv.${t.level} · ${t.size}`,
        kind: kinds.get(t.id),
        size: t.size,
        red: reds.get(t.id),
        level: t.level,
        element: t.element,
        race: t.race,
      }));
    catalog.buffs = catalog.buffs.map((b) => ({
      ...b,
      supported: true,
      description: `${b.description} · ผ่าน engine-api${b.id === "precision" ? "" : " · approx"}`,
    }));
    return catalog;
  },
  resolveStats(build, catalog) {
    const { b, projection, warnings } = input(build, catalog);
    const stats = api.resolveStats(b, engineCatalog);
    return {
      ...stats,
      sources: [...projection.sources, ...stats.sources],
      unsupported: [...new Set([...warnings, ...stats.unsupported])],
      verified: build.buffs.length ? "approx" : projection.verified,
    };
  },
  simulate(build, target, options, catalog) {
    const { b, warnings } = input(build, catalog);
    return labelled(api.simulate(b, target, options, engineCatalog), warnings);
  },
  compare(a, b, target, options, catalog) {
    const aa = input(a, catalog),
      bb = input(b, catalog);
    const result = api.compare(aa.b, bb.b, target, options, engineCatalog);
    return {
      ...result,
      a: labelled(result.a, aa.warnings),
      b: labelled(result.b, bb.warnings),
    };
  },
};
