/** Arang v3.01 InputTally!P46/P78/P99 and Q78. This is source arithmetic,
 * separate from the character-specific Increase INT value that must be given.
 */
export function referenceRoundDown(value: number) {
  if (!Number.isFinite(value)) throw Error("ค่าที่ปัดเศษต้องเป็นตัวเลข");
  // Remove only floating-point representation noise, not an arbitrary decimal.
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(value)) * 4;
  return Math.trunc(value + Math.sign(value) * tolerance);
}

export function referenceEnchantTotals(
  raw: Record<number, number>,
  tier: number,
) {
  if (!Number.isInteger(tier) || tier < 0 || tier > 10)
    throw Error("ขั้นปลุกพลัง Enchant ไม่ถูกต้อง");
  return Object.fromEntries(
    Object.entries(raw).map(([id, n]) => {
      if (!Number.isFinite(n)) throw Error("ค่า Enchant ต้องเป็นตัวเลข");
      const value = n * (1 + tier / 10);
      // The sheet floors these Enchant groups BEFORE adding other flat sources.
      // Do not floor each line or percentage properties. Other stats retain
      // their source value and downstream conversion/unsupported-state policy.
      return [id, [4, 5, 10].includes(+id) ? referenceRoundDown(value) : value];
    }),
  ) as Record<number, number>;
}

export class MissingIntMultiplierError extends Error {}

export function projectReferenceInt(input: {
  finalInt: number;
  flatDelta: number;
  percentDelta: number;
  increasePercent?: number;
}) {
  const { finalInt, flatDelta, percentDelta, increasePercent } = input;
  if (
    ![finalInt, flatDelta, percentDelta].every(Number.isFinite) ||
    finalInt < 0
  )
    throw Error("ข้อมูล INT ไม่ถูกต้อง");
  if (!flatDelta && !percentDelta) return finalInt;
  if (increasePercent === undefined)
    throw new MissingIntMultiplierError(
      "ต้องระบุ Increase INT เดิม (%) ในส่วนแปลงสแตทก่อนคำนวณ INT จากของ; ไม่ใช้0%แทนค่าที่ไม่ทราบ",
    );
  const before = 1 + increasePercent / 100,
    after = before + percentDelta;
  if (
    !Number.isFinite(before) ||
    !Number.isFinite(after) ||
    before <= 0 ||
    after <= 0
  )
    throw Error("ตัวคูณ Increase INT ต้องมากกว่าศูนย์");
  // Inverse of the final captured panel: it does not recover its lost
  // pre-rounding fraction. The caller must disclose this conditional anchor.
  const projected = referenceRoundDown((finalInt / before + flatDelta) * after);
  if (projected < 0) throw Error("INT หลังเปลี่ยนของติดลบ");
  return projected;
}
