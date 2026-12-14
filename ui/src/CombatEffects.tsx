// In-combat gear effects the captured panel never shows (Large preset, L3–L9).
// Each row starts from what the gear implies (defaultCombat) and can be switched.
import React from "react";
import { Swords } from "lucide-react";
import type { BuildInput, Catalog, CombatEffects as Combat } from "./types";
import { defaultCombat } from "./engine-bridge";

type Flag =
  | "eternalChaos" | "eternalChaosShadow" | "tender" | "spear" | "flash" | "nian" | "faceworm" | "vesper" | "mystic"
  | "alien" | "cecil" | "seeThrough";
const ROWS: { key: Flag; label: string; note: string }[] = [
  {
    key: "eternalChaos",
    label: "Eternal Chaos MAX (เพลงจากเพื่อนร่วมทีม)",
    note: "Final P.DMG Bonus (30% + 4% × เลเวลรวม÷2 ปัดลง) + 0.6% × INT/AGI ของผู้ร่าย ÷ 50 · เลเวลรวม 20 = 70% · ถือว่าติดตลอด · ตรงกับบัฟในเกม · เทียบกับเทส L10 ให้ปิดทั้งสองแถว (ตอนเทสไม่มีบัฟนี้)",
  },
  {
    key: "eternalChaosShadow",
    label: "Eternal Chaos (Shadow)",
    note: "Final P.DMG Bonus (12% + 6% × เลเวล Shadow) × เลเวลรวม ÷ 20 · Lv.4 รวม 20 = +36% · ถือว่าติดตลอด · ตรงกับบัฟในเกม",
  },
  { key: "tender", label: "Fat Tiger [Day]+[Night] · Tender", note: "Crit DMG +200% · 10 วิ ทุก 20 วิ (วัดแล้ว)" },
  { key: "spear", label: "Divinity ช่อง 1 · Spear of Eternity", note: "ดาเมจต่อมอนสเตอร์/MVP/Mini/Boss ×1.84 ตัวคูณแยก ไม่รวม Final DMG · ติด 6 วิ ทุก ~12–15 วิ (วัดแล้ว)" },
  { key: "flash", label: "Divinity ช่อง 8 · Flash", note: "Final DMG +84% · 10 วิ ทุก ~24 วิ เมื่อธาตุเป้าตรง (วัดแล้ว)" },
  { key: "nian", label: "Nian Dragon [Day]", note: "P.ATK +15% · 6 วิ ทุก 18 วิ" },
  { key: "faceworm", label: "เซต Faceworm Queen", note: "ฮิตเสริมตามตีบวกอาวุธ (+11 = 23.2%) (วัดแล้ว)" },
  { key: "vesper", label: "เซต Vesper (5 ชั้นเต็ม)", note: "P.ATK และ Final DMG ตามระดับชิ้น" },
  { key: "mystic", label: "Mystic Longbow (30 ชั้นเต็ม)", note: "Neutral Enhance +6%/ชั้น ที่ II" },
  { key: "alien", label: "เซต Ultraman 4 ใบ (Alien Adacic)", note: "×1.20 ต่อ MVP/Mini/Boss 10 วิ CD 20 วิ · ติด 3%/ฮิต · วัดที่หุ่นได้ ×1.20" },
  { key: "cecil", label: "เซต Ranger Cecil 3 ใบ", note: "×1.30 เฉพาะฮิตที่ไม่คริ (Double Strafe / Focused Shot ที่กดใช้) 12 วิ 1 ครั้ง/20 วิ · ติด 5%/ฮิต (ข้อความการ์ด)" },
  { key: "seeThrough", label: "การ์ด Christmas 2026 · See Through", note: "ไม่สนใจ Final DMG RED 10% + ดาเมจต่อบอส +1%/ฮิต สูงสุด 10 ชั้น 10 วิ 1 ครั้ง/20 วิ · ติด 20% (ข้อความไคลเอนต์)" },
];
const ACE: { value: NonNullable<Combat["ace"]>; label: string }[] = [
  { value: "none", label: "ไม่มี shadow (3 ชั้น)" },
  { value: "shadow", label: "shadow (5 ชั้น × 7.2%)" },
  { value: "shadow+timeholder", label: "shadow + Time Holder (6 × 7.6%)" },
];

export function CombatEffects({
  trial,
  catalog,
  onChange,
}: {
  trial: BuildInput;
  catalog: Catalog;
  onChange: (combat: Combat) => void;
}) {
  const auto = defaultCombat(trial, catalog);
  const now: Combat = { ...auto, ...trial.combat };
  const set = (patch: Combat) => onChange({ ...trial.combat, ...patch });
  return (
    <section className="wb-combat" aria-label="เอฟเฟกต์ระหว่างสู้">
      <h3>
        <Swords size={16} /> เอฟเฟกต์ระหว่างสู้
        <small>ไม่อยู่ในหน้าสเตท · เปิดตามของที่ใส่อยู่ให้แล้ว</small>
      </h3>
      {ROWS.map((r) => (
        <label className="wb-buff-row" key={r.key}>
          <span>
            <b>{r.label}</b>
            <small>
              {r.note}
              {now[r.key] !== auto[r.key] && " · ปรับเอง"}
            </small>
          </span>
          {r.key === "eternalChaos" && now.eternalChaos && (
            <input
              type="number"
              min={0}
              max={50000}
              className="wb-combat-refine"
              aria-label="INT หรือ AGI ของผู้ร่าย"
              title="INT หรือ AGI ที่สูงกว่าของผู้ร่าย · ค่าเริ่มต้น 11714 (ผู้ร่ายในปาร์ตี้, 8 พ.ย.) แก้ได้เมื่อเขาอัปสเตท · เว้นว่าง = ไม่มีส่วน INT/AGI"
              placeholder="INT/AGI"
              style={{ width: "5.5rem" }}
              value={now.eternalChaosStat ?? ""}
              onChange={(e) =>
                set({ eternalChaosStat: e.target.value === "" ? undefined : Math.max(0, Math.min(50000, +e.target.value || 0)) })
              }
            />
          )}
          {r.key === "eternalChaosShadow" && now.eternalChaosShadow && (
            <input
              type="number"
              min={1}
              max={10}
              className="wb-combat-refine"
              aria-label="เลเวล Eternal Chaos (Shadow)"
              title="เลเวลสกิล Shadow · Lv.4 = 36%, +6% ต่อเลเวล"
              value={now.eternalChaosShadowLevel ?? 4}
              onChange={(e) => set({ eternalChaosShadowLevel: Math.max(1, Math.min(10, Math.round(+e.target.value) || 4)) })}
            />
          )}
          {((r.key === "eternalChaos" && now.eternalChaos) ||
            (r.key === "eternalChaosShadow" && now.eternalChaosShadow && !now.eternalChaos)) && (
            <input
              type="number"
              min={2}
              max={20}
              className="wb-combat-refine"
              aria-label="เลเวลรวมของคู่แสดง"
              title="ผลรวมเลเวล Eternal Chaos ของคู่แสดง · จากบัฟในเกม: ผู้ร่าย Lv.7 → 17, Lv.10 → 20 · ใช้กับทั้งสองแถว"
              value={now.eternalChaosTotal ?? 20}
              onChange={(e) => set({ eternalChaosTotal: Math.max(2, Math.min(20, Math.round(+e.target.value) || 20)) })}
            />
          )}
          {r.key === "faceworm" && now.faceworm && (
            <input
              type="number"
              min={0}
              max={20}
              className="wb-combat-refine"
              aria-label="ตีบวกอาวุธ"
              value={now.weaponRefine ?? 0}
              onChange={(e) => set({ weaponRefine: Math.max(0, Math.min(20, +e.target.value || 0)) })}
            />
          )}
          <input
            type="checkbox"
            aria-label={r.label}
            checked={!!now[r.key]}
            onChange={(e) => set({ [r.key]: e.target.checked })}
          />
        </label>
      ))}
      <label className="wb-buff-row">
        <span>
          <b>เซตบอส Day+Night{now.bossSet ? ` · ${now.bossSet}` : ""}</b>
          <small>
            Atlas / Dr. Tenma / Hello Kitty / Cinnamoroll / Conqueror · ×1.20 ต่อ MVP/Mini/Boss 10 วิ CD 20 วิ · ติด 10%/ฮิต · ต่างเซตไม่ซ้อนกัน
            {now.bossSetEnhance ? ` · + Neutral Enhance ${now.bossSetEnhance}%` : ""}
            {(now.bossSet ?? "") !== (auto.bossSet ?? "") && " · ปรับเอง"}
          </small>
        </span>
        <input
          type="checkbox"
          aria-label="เซตบอส Day+Night"
          checked={!!now.bossSet}
          onChange={(e) =>
            set(
              e.target.checked
                ? { bossSet: auto.bossSet || "ทดลอง", bossSetEnhance: auto.bossSet ? auto.bossSetEnhance : 0 }
                : { bossSet: "", bossSetEnhance: 0 },
            )
          }
        />
      </label>
      <label className="wb-buff-row">
        <span>
          <b>Ace Tamer</b>
          <small>จำนวนชั้นและโบนัสต่อชั้นของนก/หมาป่า</small>
        </span>
        <select
          aria-label="Ace Tamer"
          value={now.ace ?? "none"}
          onChange={(e) => set({ ace: e.target.value as Combat["ace"] })}
        >
          {ACE.map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </select>
      </label>
      {trial.combat && (
        <button className="wb-button quiet" onClick={() => onChange({})}>
          กลับเป็นค่าตามของที่ใส่
        </button>
      )}
    </section>
  );
}
