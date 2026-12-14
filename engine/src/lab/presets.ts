import type { CharacterPreset } from "../core/character-profile";
import type { LabData } from "./engine";

export const SIZES = ["Large", "Medium", "Small"] as const;
export type Size = (typeof SIZES)[number];
export const SIZE_TH: Record<Size, string> = {
  Large: "ใหญ่",
  Medium: "กลาง",
  Small: "เล็ก",
};

export class PresetNotReadyError extends Error {}

/** The captured preset for a size. Only presets whose DEX/P.ATK multipliers are
 * known can run the engine; the others raise PresetNotReadyError with the reason. */
export function presetFor(data: LabData, size: string): CharacterPreset {
  const p = data.profile.presets.find((x) => x.size === size);
  if (!p) throw new PresetNotReadyError(`ไม่มีพรีเซต ${size} ในข้อมูลตัวละคร`);
  if (!p.percentCalibration?.conditionalStatModel)
    throw new PresetNotReadyError(
      `พรีเซต ${p.name} ยังไม่มีตัวคูณ Increase DEX / P.ATK รวมของตัวเอง จึงยังคำนวณไม่ได้ (ไม่ยืมค่าจาก Large)`,
    );
  return p;
}
export const presetReady = (data: LabData, size: string) => {
  try {
    presetFor(data, size);
    return true;
  } catch {
    return false;
  }
};
