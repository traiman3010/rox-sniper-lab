// Thin orchestration over the verified v7 core (src/core). It chains the same
// calls in the same order as the old Large Workbench page; it does not contain
// damage formulas of its own. Card swaps reuse the Divinity path: the card's
// static property attributes become an extra raw delta that the core projects.
import type { Catalog, GameCard, Localized } from "../core/types";
import { profileName } from "../core/character-profile";
import type {
  CapturedRune,
  CharacterPreset,
  CharacterReview,
} from "../core/character-profile";
import type { DivinityCatalog } from "../core/divinity-comparison";
import {
  applyWorkbenchBuffs,
  emptyTrialChanges,
  expectedWorkbenchDamage,
  projectWorkbenchRunes,
  workbenchAnchor,
  type ExpectedDamage,
  type TrialChanges,
  type WorkbenchSettings,
} from "../core/large-workbench";
import {
  defaultEnchantOptions,
  originalEnchants,
  projectEnchants,
  type EnchantCatalog,
  type EnchantOptions,
  type EnchantPick,
} from "../core/workbench-enchant";
import {
  applyWorkbenchEffects,
  appendFaceworm,
} from "../core/workbench-effects";
import { cardRawDelta, type CardSwap } from "./cards";

export interface LabData {
  attributes: Map<number, { name: Localized; percentage: boolean }>;
  profile: CharacterReview;
  divinity: DivinityCatalog;
  enchants: EnchantCatalog;
  catalog: Catalog;
  cards: Map<number, GameCard>;
}

/** One build: what differs from the captured preset. */
export interface Side {
  uids: string[];
  changes: TrialChanges;
  enchantPicks: EnchantPick[];
  enchantOptions: EnchantOptions;
  cards: CardSwap[];
  /** Extra raw property deltas (marginal-value probes only; never saved). */
  rawExtra?: Record<number, number>;
}

/** User rule (2026-10-17): the preset's total Increase INT is what its equipped
 * Divinity carries (property 308); no Divinity Increase INT means 0%. An explicit
 * settings.intIncreasePercent overrides it. */
export const divinityIntIncrease = (preset: CharacterPreset) =>
  Math.round(
    preset.runes
      .flatMap((r) => r.attributes ?? [])
      .filter((a) => a.attrId === 308)
      .reduce((n, a) => n + (a.rawValue ?? 0), 0) * 1e6,
  ) / 1e4;

export const sortedRunes = (preset: CharacterPreset) =>
  [...preset.runes].sort((a, b) => a.slot! - b.slot!);

export function baselineSide(preset: CharacterPreset): Side {
  return {
    uids: sortedRunes(preset).map((r) => r.uid),
    changes: emptyTrialChanges(),
    enchantPicks: originalEnchants(preset),
    enchantOptions: defaultEnchantOptions(preset),
    cards: [],
  };
}

export function defaultSettings(
  catalog: Catalog,
  targetId?: string,
): WorkbenchSettings {
  return {
    targetId:
      targetId ??
      catalog.targets.find((t) => t.id === "Phreeoni:160")?.id ??
      catalog.targets.find((t) => t.size === "Large")!.id,
    element: "Neutral",
    attackRate: 5,
    falconChance: 30,
    natureChance: 36,
    wolfChance: 20.75,
    natureEnabled: true,
    wolfEnabled: true,
    shadowEnabled: true,
    natureCooldown: 2.7,
    natureWeights: [1, 1, 1],
    aceStacks: 3,
    buffMode: "sheet-average",
    trueSight: false,
    array: false,
    buffsBoth: true,
    activeEffects: [],
    improve: false,
    precision: false,
    spooky: false,
    precisionAttackRate: 1,
    precisionCooldown: 40,
  };
}

const runesOf = (data: LabData, uids: string[]) =>
  uids.map((uid) => {
    const r = data.profile.ownedRunes.find((x) => x.uid === uid);
    if (!r) throw Error(`ไม่พบ Divinity UID ${uid} ในคลัง`);
    return r;
  });

export type Anchor = ReturnType<typeof workbenchAnchor>;

export function anchorFor(
  data: LabData,
  preset: CharacterPreset,
  settings: WorkbenchSettings,
): Anchor {
  return workbenchAnchor(data.profile, preset, data.catalog, settings);
}

/** Item/stat projection of one side, before buffs and active effects. */
export function projectSide(
  data: LabData,
  preset: CharacterPreset,
  anchor: Anchor,
  side: Side,
  settings: WorkbenchSettings,
) {
  const enchant = projectEnchants(
    data.profile,
    preset,
    data.enchants,
    side.enchantPicks,
    side.enchantOptions,
  );
  const card = cardRawDelta(data, preset, side.cards);
  const extra: Record<number, number> = { ...enchant.rawDelta };
  for (const [id, n] of [
    ...Object.entries(card.rawDelta),
    ...Object.entries(side.rawExtra ?? {}),
  ])
    extra[+id] = (extra[+id] ?? 0) + n;
  const runes = runesOf(data, side.uids);
  const projection = projectWorkbenchRunes(
    data.profile,
    preset,
    anchor.build,
    runes,
    data.divinity,
    side.changes,
    extra,
    {
      intIncreasePercent:
        settings.intIncreasePercent ?? divinityIntIncrease(preset),
    },
  );
  // Replace the core's generic "not converted" lines with a classified list:
  // stats that cannot change physical PvE damage are informational only.
  projection.notes = projection.notes.filter(
    (n) => !n.startsWith("ยังไม่แปลงผลต่าง"),
  );
  const ignored: string[] = [];
  for (const [id, n] of Object.entries(projection.rawDelta)) {
    if (CORE_CONVERTED.has(+id)) continue;
    const a = data.attributes.get(+id);
    const name = a ? profileName(a.name, id) : `property ${id}`;
    const shown = `${n > 0 ? "+" : ""}${Number((n * (a?.percentage ? 100 : 1)).toFixed(4))}${a?.percentage ? "%" : ""}`;
    if (NO_DAMAGE_ATTRS.has(+id)) ignored.push(`${name} ${shown}`);
    else
      projection.notes.push(`ยังไม่แปลงผลต่าง ${name} ${shown} เป็นผลต่อดาเมจ`);
  }
  if (ignored.length)
    projection.notes.push(
      `ไม่มีผลต่อดาเมจกายภาพ PvE จึงไม่นับ: ${ignored.join(" · ")}`,
    );
  projection.notes.push(...enchant.notes, ...card.notes);
  return { projection, enchant, card, runes };
}

/** Property ids the core projection converts (large-workbench.ts `known`). */
const CORE_CONVERTED = new Set([
  4, 308, 5, 10, 49, 309, 314, 334, 22, 71, 19, 301, 377, 120, 121, 122,
  ...Array.from({ length: 10 }, (_, i) => 100 + i),
  ...Array.from({ length: 10 }, (_, i) => 110 + i),
  ...Array.from({ length: 10 }, (_, i) => 146 + i),
]);
/** Defensive, sustain and magic properties: no term of the physical PvE hit
 * (Arang Output!AL4/AL8) or of the proc model reads them. */
export const NO_DAMAGE_ATTRS = new Set([
  3, 11, 23, 24, 25, 32, 33, 38, 43, 45, 50, 51, 52, 58, 59, 70, 72, 85, 302,
  307, 312, 313, 315, 316, 317, 328, 329, 378,
]);

export interface SideResult {
  damage: ExpectedDamage;
  stats: ReturnType<typeof applyWorkbenchBuffs>["build"]["stats"];
  notes: string[];
  buffNotes: string[];
  unsupported: string[];
  enchant: ReturnType<typeof projectEnchants>;
  runes: CapturedRune[];
}

/** Full chain for one side: projection → active effects → buffs → 60 s expectation. */
export function evaluateSide(
  data: LabData,
  preset: CharacterPreset,
  anchor: Anchor,
  side: Side,
  settings: WorkbenchSettings,
  applyBuffs: boolean,
  onEmit?: (time: number, id: string, count: number, damage: number) => void,
): SideResult {
  const { projection, enchant, card, runes } = projectSide(
    data,
    preset,
    anchor,
    side,
    settings,
  );
  const fx = applyWorkbenchEffects(
    projection.build,
    preset,
    data.catalog,
    runes,
    data.divinity,
    settings.activeEffects ?? [],
    projection.elementEnhancements,
  );
  const buffed = applyWorkbenchBuffs(
    fx.build,
    preset,
    data.catalog,
    settings,
    applyBuffs,
  );
  const damage = appendFaceworm(
    expectedWorkbenchDamage(
      buffed.build,
      data.catalog,
      settings,
      anchor.scenario,
      buffed.pveMultiplier * fx.multiplier,
      applyBuffs,
      onEmit,
    ),
    fx.faceworm,
    settings.element,
  );
  return {
    damage,
    stats: buffed.build.stats,
    notes: [...projection.notes, ...fx.notes],
    buffNotes: buffed.notes,
    unsupported: [
      ...new Set([...unsupportedNotes(projection.notes), ...card.unsupported]),
    ],
    enchant,
    runes,
  };
}

/** Notes that mean part of the change is not converted to damage. A result
 * with any of these is shown but never ranked as if complete. */
export const UNSUPPORTED_PATTERN =
  /ยังไม่แปลง|แท็กเปลี่ยน|โบนัสเซตแท็กเปลี่ยน|แสงรัศมีเปลี่ยน|เกรด\/ระดับ|ผลเซตยังไม่|โบนัสเซตยังไม่|หลายระดับดาว|ไม่มีค่าสแตท|ไม่มีในแค็ตตาล็อก/;
/** Reasons that come only from Divinity tags / sets / lights / grade. */
export const TAG_ONLY_PATTERN = /แท็ก|แสงรัศมี|เกรด\/ระดับ/;
export const unsupportedNotes = (notes: string[]) =>
  notes.filter((n) => UNSUPPORTED_PATTERN.test(n));

export interface Comparison {
  before: SideResult;
  after: SideResult;
  diff: number | null;
}

/** A (baseline or saved trial) vs B (the trial being edited) under B's settings. */
export function compare(
  data: LabData,
  preset: CharacterPreset,
  a: Side,
  b: Side,
  settings: WorkbenchSettings,
): Comparison {
  const anchor = anchorFor(data, preset, settings);
  const before = evaluateSide(
    data,
    preset,
    anchor,
    a,
    settings,
    settings.buffsBoth,
  );
  const after = evaluateSide(data, preset, anchor, b, settings, true);
  return {
    before,
    after,
    diff:
      before.damage.total > 0
        ? (after.damage.total / before.damage.total - 1) * 100
        : null,
  };
}
