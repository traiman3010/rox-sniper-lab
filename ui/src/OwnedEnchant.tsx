import React from "react";
import { Archive, Repeat } from "lucide-react";
import type { BuildInput, Catalog, GearPick } from "./types";
import {
  backupRows,
  enchantPicks,
  lineText,
  matchEnchant,
  setsForPiece,
  type OwnedEnchant,
} from "./owned-inventory";

/** Which owned set each piece of a build holds (by the set's key). */
function holders(catalog: Catalog, build: BuildInput, presetSize?: string) {
  const out = new Map<OwnedEnchant, string>();
  if (!catalog.owned) return out;
  for (const g of build.gear) {
    const m = g.enchants.length ? matchEnchant(catalog.owned, catalog, g, presetSize) : null;
    if (m && !out.has(m.set)) out.set(m.set, g.slot);
  }
  return out;
}

function Lines({ set, useBackup }: { set: OwnedEnchant; useBackup?: boolean[] }) {
  return (
    <ol className="wb-owned-lines">
      {[0, 1, 2].map((r) => (
        <li key={r} className={useBackup?.[r] ? "backup-on" : ""}>
          <span>{lineText(set.active[r])}</span>
          {set.backup[r] && (
            <small>
              สำรอง: {lineText(set.backup[r])}
              {useBackup?.[r] ? " · ใช้อยู่" : ""}
            </small>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * Enchant library for the piece being edited: the owned set on it with a
 * per-piece backup switch, and the other owned sets this piece can take.
 * Rows go through the normal Enchant checks and engine; nothing is computed here.
 */
export function PieceEnchantLibrary({
  catalog,
  trial,
  pick,
  presetSize,
  slotName,
  onChange,
}: {
  catalog: Catalog;
  trial: BuildInput;
  pick: GearPick;
  presetSize?: string;
  slotName: (slot: string) => string;
  onChange: (enchants: GearPick["enchants"], label: string) => void;
}) {
  const inv = catalog.owned;
  if (!inv) return null;
  const sets = setsForPiece(inv, catalog, pick);
  if (!sets.length) return null;
  const now = pick.enchants.length ? matchEnchant(inv, catalog, pick, presetSize) : null;
  const held = holders(catalog, trial, presetSize);
  const rows = now ? backupRows(now.set) : [];
  const allBackup = !!now && rows.length > 0 && rows.every((r) => now.useBackup[r]);
  return (
    <div className="wb-owned">
      <div className="wb-owned-title">
        <Archive size={14} />
        <b>Enchant ในคลัง</b>
        <small>
          ใส่ชิ้นนี้ได้ {sets.length} ชุด · จากไฟล์ตัวละคร{" "}
          {inv.captured ? new Date(inv.captured).toLocaleDateString("th-TH", { day: "numeric", month: "short" }) : ""}
        </small>
      </div>
      {now ? (
        <div className="wb-owned-set current">
          <div className="wb-owned-head">
            <span>ชุดที่อยู่บนชิ้นนี้ …{now.set.key}</span>
            {rows.length > 0 && (
              <button
                className={`wb-button ${allBackup ? "primary" : ""}`}
                aria-pressed={allBackup}
                onClick={() => {
                  const useBackup = [0, 1, 2].map((r) => !allBackup && rows.includes(r));
                  onChange(enchantPicks(now.set, useBackup), allBackup ? "กลับไปใช้ Enchant ที่ใส่อยู่" : `ใช้เซตสำรอง ${rows.length} แถว`);
                }}
              >
                <Repeat size={13} />
                {allBackup ? "ใช้ชุดหลัก" : `สลับเป็นเซตสำรอง (${rows.map((r) => `แถว ${r + 1}`).join(", ")})`}
              </button>
            )}
          </div>
          <Lines set={now.set} useBackup={now.useBackup} />
        </div>
      ) : (
        <p className="wb-owned-none">Enchant บนชิ้นนี้ตอนนี้ไม่ตรงชุดใดในคลัง (แก้เองหรือมาจากแค็ตตาล็อก)</p>
      )}
      {sets
        .filter((s) => s !== now?.set)
        .map((s) => {
          const on = held.get(s);
          return (
            <div className="wb-owned-set" key={s.key}>
              <div className="wb-owned-head">
                <span>
                  ชุด …{s.key}
                  {on && on !== pick.slot ? ` · อยู่บน${slotName(on)}` : ""}
                </span>
                <button
                  className="wb-button"
                  disabled={!!on && on !== pick.slot}
                  title={on && on !== pick.slot ? "ชุดนี้อยู่บนอีกชิ้น ย้ายออกก่อน" : ""}
                  onClick={() => onChange(enchantPicks(s, [false, false, false]), `ใส่ Enchant ชุด …${s.key}`)}
                >
                  ใส่ชุดนี้
                </button>
              </div>
              <Lines set={s} />
            </div>
          );
        })}
    </div>
  );
}

/** Every owned set, read only, with where it sits in the given build. */
export function OwnedLibrary({
  catalog,
  build,
  presetSize,
  slotName,
}: {
  catalog: Catalog;
  build: BuildInput;
  presetSize?: string;
  slotName: (slot: string) => string;
}) {
  const inv = catalog.owned;
  if (!inv) return null;
  const held = holders(catalog, build, presetSize);
  return (
    <div className="wb-owned wb-owned-all">
      {inv.enchants.map((s) => {
        const on = held.get(s);
        return (
          <div className="wb-owned-set" key={s.key}>
            <div className="wb-owned-head">
              <span>
                …{s.key} · ใส่ได้: {s.slots.map(slotName).join(", ") || "—"}
                {on ? ` · อยู่บน${slotName(on)}` : " · ในคลัง"}
              </span>
            </div>
            <Lines set={s} />
            {s.unresolved.length > 0 && <small className="wb-owned-none">ถอดไม่ได้: {s.unresolved.join(" · ")}</small>}
          </div>
        );
      })}
    </div>
  );
}
