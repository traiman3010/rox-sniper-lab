import { createEffectSelection, EFFECT_RULES, type EffectSelection, type BossStacking } from "./effect-rules";
import type { GearSlot } from "./types";

export interface CombatLabSettings {
  duration: number;
  seed: number;
  runs: number;
  targetKind: "normal" | "MVP" | "MINI" | "boss";
  poisoned: boolean;
  statuses: string[];
  shadowEnhance: number;
  bossStacking: BossStacking;
  applyToMeasured: boolean;
  enforceLoadout: boolean;
  effects: EffectSelection[];
}
export interface StatSources {
  cards: "additional" | "included";
  enchants: "additional" | "included";
}
export interface SlotConfiguration { refine: number; openedCardSlots: number }
export const defaultStatSources = (): StatSources => ({ cards: "additional", enchants: "additional" });
export const defaultSlotConfiguration = (): Record<GearSlot, SlotConfiguration> => ({
  weapon: { refine: 0, openedCardSlots: 3 }, clothes: { refine: 0, openedCardSlots: 1 },
  cloak: { refine: 0, openedCardSlots: 1 }, shoes: { refine: 0, openedCardSlots: 1 },
  accessory1: { refine: 0, openedCardSlots: 1 }, accessory2: { refine: 0, openedCardSlots: 1 },
  talisman: { refine: 0, openedCardSlots: 1 }, headTop: { refine: 0, openedCardSlots: 1 },
  headMiddle: { refine: 0, openedCardSlots: 1 }, headLower: { refine: 0, openedCardSlots: 1 },
});
export const defaultCombatLab = (): CombatLabSettings => ({
  duration: 180, seed: 20261014, runs: 10, targetKind: "MVP", poisoned: false,
  statuses: [], shadowEnhance: 0, bossStacking: "additive", applyToMeasured: false, enforceLoadout: true,
  effects: EFFECT_RULES.map((r) => createEffectSelection(r.id)),
});

export const cardSlotIds: Record<GearSlot, number[]> = {
  weapon: [0, 1], clothes: [2], cloak: [3], shoes: [4], accessory1: [5, 6],
  accessory2: [5, 6], talisman: [13], headTop: [7], headMiddle: [8], headLower: [9],
};
