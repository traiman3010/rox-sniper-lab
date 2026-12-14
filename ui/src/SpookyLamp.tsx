import React from "react";
import { Info, Sparkles, Star } from "lucide-react";
import type { BuildInput } from "./types";
import { spiritStars } from "./presets";
import { spookyStarInfo } from "./engine-bridge";

const signedPct = (v: number | undefined) =>
  v === undefined ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

export function SpookyLamp({
  base,
  trial,
  onChange,
  starDiffs,
}: {
  base: BuildInput;
  trial: BuildInput;
  onChange: (b: BuildInput) => void;
  // DPM % vs the current star, with the spirit skill on (60 s timeline).
  starDiffs?: Record<number, number> | null;
}) {
  const stars = spiritStars(trial),
    current = spiritStars(base),
    enabled = trial.buffs.includes("spooky");
  // Star parameters come from the engine (old-sheet fallback, approx).
  const now = spookyStarInfo(current),
    next = spookyStarInfo(stars);
  // Star parameters come from in-game tooltips (★4/★5); cooldown 40 s confirmed by the owner.
  const rows: [string, (s: NonNullable<typeof now>) => string][] = [
    ["โบนัสบัฟ", (s) => `ดาเมจ +${s.buffPct}%`],
    ["ดาเมจ Elegy (PvE)", (s) => `ประมาณ ${s.elegyTicks} ติ๊ก × CritDMG × ${s.elegyScale * s.elegyCoef}×P.ATK`],
    ["ระยะเวลา / คูลดาวน์", (s) => `${s.seconds} วิ / ทุก ${s.period} วิ`],
  ];
  return (
    <section className="wb-spirit-settings" aria-label="ตั้งค่าดาว Spooky Lamp">
      <div className="wb-spirit-heading">
        <span className="wb-spirit-icon">
          <Sparkles size={23} />
        </span>
        <div>
          <h3>
            Spooky Lamp <small>Elegy</small>
          </h3>
          <p>ของคุณ ★{current} · ทดลองเปลี่ยนดาวได้</p>
        </div>
        <span className="wb-pending-tag">★1–★3 approx</span>
      </div>
      <fieldset className="wb-star-selector">
        <legend>ดาวที่อยากลอง</legend>
        <div role="group" aria-label="ดาว Spooky Lamp">
          {([1, 2, 3, 4, 5] as const).map((n) => (
            <button
              type="button"
              key={n}
              aria-label={`Spooky Lamp ${n} ดาว`}
              aria-pressed={stars === n}
              onClick={() =>
                onChange({ ...trial, spirit: { id: "spooky-lamp", stars: n } })
              }
            >
              <Star size={15} fill={stars === n ? "currentColor" : "none"} />
              {n}
              {n === current ? (
                <small>ปัจจุบัน</small>
              ) : (
                starDiffs && <small>{signedPct(starDiffs[n])}</small>
              )}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="wb-spirit-comparison">
        <table>
          <caption>เทียบดาวของคุณกับชุดทดลอง</caption>
          <thead>
            <tr>
              <th>รายละเอียด</th>
              <th>ปัจจุบัน ★{current}</th>
              <th>ทดลอง ★{stars}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>ใช้สกิลสปิริต</th>
              <td>{base.buffs.includes("spooky") ? "เปิด" : "ปิด"}</td>
              <td>{enabled ? "เปิด" : "ปิด"}</td>
            </tr>
            {rows.map(([label, show]) => (
              <tr key={label}>
                <th>{label}</th>
                <td>{now ? show(now) : "—"}</td>
                <td>{next ? show(next) : "—"}</td>
              </tr>
            ))}
            <tr className="wb-spirit-diff">
              <th>ส่วนต่างดาเมจ</th>
              <td colSpan={2}>
                {starDiffs
                  ? stars === current
                    ? "ดาวเท่าเดิม ไม่มีส่วนต่าง"
                    : `DPM ${signedPct(starDiffs[stars])} เทียบ ★${current} (60 วิ)`
                  : "—"}
                {!enabled && starDiffs && (
                  <small> · คิดแบบเปิดใช้สกิลสปิริต ตอนนี้ยังปิดอยู่ จึงยังไม่รวมในผลด้านข้าง</small>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="wb-inline-notice">
        <Info size={15} />
        <span>
          ตาม tooltip ในเกม: ★4 ใช้สกิลแล้วดาเมจต่อมอนสเตอร์ +40% นาน 12 วิ, ★5
          นาน 24 วิ (ส่วนอื่นของ ★5 ใช้ใน PvP เท่านั้น) +40% อยู่วงบวกเดียวกับ
          Focused mark และ True Sight วง Elegy ตีมอนสเตอร์ 6 ติ๊ก/ครั้ง (ค่าประมาณ
          ปรับจากการวัด SP1/SP2 ที่หุ่นฝึก)
          คูลดาวน์ 40 วิ ทั้ง ★4 และ ★5 (ตรวจในเกมแล้ว) ★1–★3 ยังไม่เห็น
          tooltip ใช้ค่าเดียวกับ ★4 สเตทสปิริตที่อยู่ในฐานตัวละครรวมไว้แล้ว
          ไม่บวกซ้ำ
        </span>
      </p>
    </section>
  );
}
