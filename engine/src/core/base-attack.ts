export type DexMeasurement = "total" | "raw";

export function calibrateBaseAttack(input: {
  patk: number;
  patkLoss: number;
  dexLoss: number;
  increaseDex: number;
  dexMeasurement: DexMeasurement;
}) {
  const { patk, patkLoss, dexLoss, increaseDex, dexMeasurement } = input;
  if (![patk, patkLoss, dexLoss, increaseDex].every(Number.isFinite))
    throw Error("กรอกค่าที่เป็นตัวเลขจำกัด");
  if (patk <= 0 || patkLoss <= 0 || dexLoss <= 0)
    throw Error("P.ATK รวม, P.ATK ที่ลด และ DEX ที่ลด ต้องมากกว่า 0");
  if (increaseDex <= -100) throw Error("Increase DEX ต้องมากกว่า −100%");
  const finalDexLoss =
    dexMeasurement === "raw" ? dexLoss * (1 + increaseDex / 100) : dexLoss;
  const multiplier = patkLoss / (finalDexLoss * 10);
  const baseAttack = patk / multiplier;
  if (
    ![finalDexLoss, multiplier, baseAttack].every(Number.isFinite) ||
    multiplier <= 0 ||
    multiplier > 1e12
  )
    throw Error("ค่าที่กรอกทำให้คำนวณตัวคูณไม่ได้");
  return {
    finalDexLoss,
    multiplier,
    attackIncreasePercent: (multiplier - 1) * 100,
    baseAttack,
  };
}
