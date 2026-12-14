import type {
  CharacterPreset,
  CharacterReview,
  CapturedRune,
} from "./character-profile";
import type { Catalog } from "./types";
import type { DivinityCatalog } from "./divinity-comparison";
import type {
  EnchantCatalog,
  EnchantOptions,
  EnchantPick,
} from "./workbench-enchant";
import { projectEnchants } from "./workbench-enchant";
import {
  projectWorkbenchRunes,
  applyWorkbenchBuffs,
  expectedWorkbenchDamage,
  workbenchAnchor,
  type TrialChanges,
  type WorkbenchSettings,
} from "./large-workbench";
import { applyWorkbenchEffects, appendFaceworm } from "./workbench-effects";
import { MissingIntMultiplierError } from "./workbench-stat-reference";
export interface EnchantSuggestion {
  slot: number;
  position: number;
  oldId: number;
  newId: number;
  level: number;
  damage: number;
  diff: number;
  picks: EnchantPick[];
}
export async function suggestWorkbenchEnchants(
  profile: CharacterReview,
  preset: CharacterPreset,
  catalog: Catalog,
  divinity: DivinityCatalog,
  enchants: EnchantCatalog,
  selected: CapturedRune[],
  changes: TrialChanges,
  picks: EnchantPick[],
  options: EnchantOptions,
  settings: WorkbenchSettings,
  progress?: (n: number) => void,
) {
  const anchor = workbenchAnchor(profile, preset, catalog, settings);
  const score = (p: EnchantPick[]) => {
    const ep = projectEnchants(profile, preset, enchants, p, options);
    const projection = projectWorkbenchRunes(
      profile,
      preset,
      anchor.build,
      selected,
      divinity,
      changes,
      ep.rawDelta,
      { intIncreasePercent: settings.intIncreasePercent },
    );
    if (
      projection.notes.some((n) =>
        /ยังไม่แปลง|แท็กเปลี่ยน|โบนัสเซตแท็กเปลี่ยน|แสงรัศมีเปลี่ยน|เกรด\/ระดับ/.test(
          n,
        ),
      )
    )
      throw Error(
        "การเปลี่ยน Divinity/สแตทปัจจุบันยังมีผลที่แปลงไม่ครบ จึงยังจัดอันดับ Enchant ไม่ได้",
      );
    const fx = applyWorkbenchEffects(
        projection.build,
        preset,
        catalog,
        selected,
        divinity,
        settings.activeEffects ?? [],
        projection.elementEnhancements,
      ),
      buff = applyWorkbenchBuffs(fx.build, preset, catalog, settings, true);
    return appendFaceworm(
      expectedWorkbenchDamage(
        buff.build,
        catalog,
        settings,
        anchor.scenario,
        buff.pveMultiplier * fx.multiplier,
        true,
      ),
      fx.faceworm,
      settings.element,
    ).total;
  };
  const base = score(picks);
  if (base <= 0) throw Error("ดาเมจฐานเป็นศูนย์จึงเปรียบเทียบไม่ได้");
  const suggestions: EnchantSuggestion[] = [];
  let tried = 0,
    rejected = 0,
    missingIntMultiplier = 0;
  // Same city/library and same level: compares legal replacements, not unequal arbitrary stat amounts.
  for (const pick of picks)
    for (let position = 0; position < 3; position++) {
      const old = pick.lines[position],
        entry = enchants.entries.find((e) => e.id === old.id);
      if (!entry) continue;
      for (const next of enchants.entries.filter(
        (e) =>
          e.libraryId === entry.libraryId &&
          e.id !== entry.id &&
          e.levels[String(old.level)],
      )) {
        if (++tried > 512) throw Error("จำนวนตัวเลือกเกินขอบเขต512");
        const candidate = picks.map((p) =>
          p.slot === pick.slot
            ? {
                ...p,
                lines: p.lines.map((l, i) =>
                  i === position ? { id: next.id, level: old.level } : { ...l },
                ),
              }
            : p,
        );
        try {
          const damage = score(candidate),
            diff = (damage / base - 1) * 100;
          if (diff > 1e-7)
            suggestions.push({
              slot: pick.slot,
              position,
              oldId: old.id,
              newId: next.id,
              level: old.level,
              damage,
              diff,
              picks: candidate,
            });
        } catch (e) {
          rejected++;
          if (e instanceof MissingIntMultiplierError) missingIntMultiplier++;
        }
        if (tried % 12 === 0) {
          progress?.(tried);
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }
    }
  progress?.(tried);
  return {
    base,
    tried,
    rejected,
    missingIntMultiplier,
    suggestions: suggestions.sort((a, b) => b.diff - a.diff).slice(0, 5),
  };
}
