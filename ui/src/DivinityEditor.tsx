import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Info, Minus, Package, Plus, RotateCcw, Trophy } from "lucide-react";
import type { DivinityData, DivinityPiece } from "./types";
import {
  PART_NAMES,
  QUALITY_NAMES,
  attrText as fmt,
  deputyCount,
  lightAllowed,
  maxLevel,
  normalizePiece,
  pieceAttributes,
  rowText,
  suitSummary,
  typeOf,
  typesForPart,
} from "./divinity";

const same = (a?: DivinityPiece, b?: DivinityPiece) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Plain-stat difference of one piece vs the base piece (catalog units). */
function pieceDelta(d: DivinityData, a: DivinityPiece | undefined, b: DivinityPiece) {
  const out = new Map<number, number>();
  try {
    for (const [id, v] of pieceAttributes(d, b)) out.set(id, (out.get(id) ?? 0) + v);
    if (a) for (const [id, v] of pieceAttributes(d, a)) out.set(id, (out.get(id) ?? 0) - v);
  } catch {
    return [];
  }
  return [...out].filter(([, v]) => Math.abs(v) > 1e-9);
}

export function DivinityEditor({
  data,
  pieces,
  basePieces,
  onChange,
  onRank,
}: {
  data: DivinityData;
  pieces: DivinityPiece[];
  basePieces: DivinityPiece[];
  onChange: (pieces: DivinityPiece[]) => void;
  /** Opens the Divinity ranking for one slot or all 8; omitted = no button. */
  onRank?: (scope: number | "all") => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const suits = useMemo(() => suitSummary(data, pieces), [data, pieces]);
  const set = (p: DivinityPiece) =>
    onChange(pieces.map((x) => (x.part === p.part ? normalizePiece(data, p) : x)));
  return (
    <div className="wb-divinity">
      <p className="wb-divinity-note">
        <span className="wb-approx">approx</span>
        สเตทคงที่ผ่านตัวคูณเดียวกับอุปกรณ์ · Flash ช่อง 1 และ 8 คิดในเอฟเฟกต์ระหว่างสู้ ·
        ป้าย เซตป้าย และ Flash ช่อง 2–7
        <em className="wb-not-counted">ไม่ได้คิด</em>
      </p>
      {onRank && (
        <button className="wb-rank-open" onClick={() => onRank("all")}>
          <Trophy size={17} />
          <span>
            <b>จัดอันดับ Divinity</b>
            <small>ลองสเตทรอง ชิ้นในคลัง และ Flash ทุกช่อง · เทียบ DPM</small>
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      <ol className="wb-divinity-list">
        {pieces.map((p) => {
          const t = typeOf(data, p.typeId),
            base = basePieces.find((b) => b.part === p.part),
            changed = !same(base, p),
            expanded = open === p.part;
          return (
            <li key={p.part} className={`wb-divinity-piece ${changed ? "is-changed" : ""}`}>
              <button
                className="wb-divinity-head"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : p.part)}
              >
                <span className={`wb-divinity-badge q${t?.quality ?? 0}`}>{p.part}</span>
                <span>
                  <b>
                    {PART_NAMES[p.part]}
                    {changed && <i />}
                  </b>
                  <small>
                    {QUALITY_NAMES[t?.quality ?? 0]} · Lv.{p.level}
                    {p.light ? " · Flash" : ""} · สเตทรอง {p.deputyIds.length}
                  </small>
                </span>
                <ChevronDown size={16} />
              </button>
              {expanded && (
                <PieceEditor
                  data={data}
                  piece={p}
                  base={base}
                  onChange={set}
                  onRank={onRank && (() => onRank(p.part))}
                />
              )}
            </li>
          );
        })}
      </ol>
      <section className="wb-divinity-suits">
        <h3>
          เซตป้าย <em className="wb-not-counted">ไม่ได้คิด</em>
        </h3>
        <p className="wb-divinity-text">
          <Info size={13} /> ทุกเซตทำงานกับ affix ของ MVP/MINI หรือเป็นผลป้องกัน · เป้าทดสอบไม่มี affix
        </p>
        {suits.map((s) => (
          <p key={s.group}>
            <b>
              {s.name} {s.count} ป้าย
            </b>
            {s.active.length
              ? s.active.map((a) => <span key={a.need}>{a.description}</span>)
              : <span>ยังไม่ถึง 3 ป้าย</span>}
          </p>
        ))}
      </section>
    </div>
  );
}

function PieceEditor({
  data,
  piece,
  base,
  onChange,
  onRank,
}: {
  data: DivinityData;
  piece: DivinityPiece;
  base?: DivinityPiece;
  onChange: (p: DivinityPiece) => void;
  onRank?: () => void;
}) {
  const [showOwned, setShowOwned] = useState(false);
  const t = typeOf(data, piece.typeId)!;
  const pool = data.deputies[t.deputyPool] ?? [];
  const slots = deputyCount(data, t.id, piece.level);
  const main = data.main[`${t.part}:${t.quality}:${piece.level}`] ?? [];
  const delta = pieceDelta(data, base, piece);
  const owned = useMemo(
    () =>
      data.owned
        .filter((o) => o.part === piece.part)
        .sort(
          (a, b) =>
            (typeOf(data, b.typeId)?.quality ?? 0) - (typeOf(data, a.typeId)?.quality ?? 0) ||
            b.level - a.level,
        ),
    [data, piece.part],
  );
  const flash = data.lights.find((l) => l.id === t.lightId);
  return (
    <div className="wb-divinity-editor">
      <div className="wb-divinity-delta" aria-live="polite">
        {delta.length ? (
          delta.map(([id, v]) => (
            <span key={id} className={v > 0 ? "gain" : "loss"}>
              {fmt(data, id, v)}
            </span>
          ))
        ) : (
          <span>สเตทเท่ากับชิ้นฐาน</span>
        )}
      </div>
      {onRank && (
        <button className="wb-rank-open" onClick={onRank}>
          <Trophy size={17} />
          <span>
            <b>หาตัวเลือกที่ดีที่สุดของช่องนี้</b>
            <small>ลองสเตทรองทุกแถว ชิ้นในคลัง{t.part === 1 || t.part === 8 ? " และ Flash" : ""} · เทียบ DPM</small>
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      <button className="wb-button quiet wb-owned-toggle" onClick={() => setShowOwned(!showOwned)}>
        <Package size={15} />
        เลือกจากคลังของคุณ ({owned.length} ชิ้น)
        <ChevronDown size={14} />
      </button>
      {showOwned && (
        <div className="wb-owned-list">
          {owned.map((o, i) => {
            const ot = typeOf(data, o.typeId);
            let text = "";
            try {
              text = rowText(
                data,
                pieceAttributes(data, o).filter(([id]) => ![32, 33, 23, 24].includes(id)),
              );
            } catch {
              text = "ข้อมูลไม่ครบ";
            }
            return (
              <button
                key={i}
                className={same(o, piece) ? "active" : ""}
                onClick={() => {
                  onChange(structuredClone(o));
                  setShowOwned(false);
                }}
              >
                <b>
                  {QUALITY_NAMES[ot?.quality ?? 0]} Lv.{o.level}
                  {o.light ? " · Flash" : ""}
                </b>
                <small>{text}</small>
              </button>
            );
          })}
        </div>
      )}
      <div className="wb-divinity-fields">
        <div className="wb-rank-segment" role="group" aria-label="คุณภาพ">
          {typesForPart(data, piece.part).map((x) => (
            <button
              key={x.id}
              aria-pressed={x.id === piece.typeId}
              onClick={() => onChange({ ...piece, typeId: x.id })}
            >
              {QUALITY_NAMES[x.quality]}
            </button>
          ))}
        </div>
        <div className="wb-stepper" role="group" aria-label="เลเวล Divinity">
          <button
            aria-label="ลดเลเวล"
            disabled={piece.level <= 0}
            onClick={() => onChange({ ...piece, level: piece.level - 1 })}
          >
            <Minus size={16} />
          </button>
          <span>Lv.{piece.level}</span>
          <button
            aria-label="เพิ่มเลเวล"
            disabled={piece.level >= maxLevel(data, t.quality)}
            onClick={() => onChange({ ...piece, level: piece.level + 1 })}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
      <h4>สเตทหลัก</h4>
      <p className="wb-divinity-main">{rowText(data, main) || "—"}</p>
      <h4>
        สเตทรอง <small>{slots} ช่องที่ Lv.{piece.level}</small>
      </h4>
      {Array.from({ length: slots }, (_, i) => {
        const id = piece.deputyIds[i];
        return (
          <select
            key={i}
            className="wb-divinity-select"
            aria-label={`สเตทรอง ${i + 1}`}
            value={id ?? ""}
            onChange={(e) => {
              const next = [...piece.deputyIds];
              if (e.target.value) next[i] = +e.target.value;
              else next.splice(i, 1);
              onChange({ ...piece, deputyIds: next.filter(Boolean) });
            }}
          >
            <option value="">{id ? "ถอดสเตทนี้" : "เลือกสเตทรอง"}</option>
            {pool
              .filter((r) => r.id === id || !piece.deputyIds.includes(r.id))
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {rowText(data, r.attrs)}
                </option>
              ))}
          </select>
        );
      })}
      <h4>
        ป้าย <em className="wb-not-counted">ไม่ได้คิด · ผลกับ affix ของ MVP</em>
      </h4>
      {Array.from({ length: t.labelNum }, (_, i) => (
        <select
          key={i}
          className="wb-divinity-select"
          aria-label={`ป้าย ${i + 1}`}
          value={piece.labels[i] ?? ""}
          onChange={(e) => {
            const next = [...piece.labels];
            if (e.target.value) next[i] = +e.target.value;
            else next.splice(i, 1);
            onChange({ ...piece, labels: next.filter(Boolean) });
          }}
        >
          <option value="">ไม่มีป้าย</option>
          {t.labels.map((id) => {
            const l = data.labels.find((x) => x.id === id);
            return (
              <option key={id} value={id}>
                {l?.name ?? id}
              </option>
            );
          })}
        </select>
      ))}
      {piece.labels.map((id) => {
        const l = data.labels.find((x) => x.id === id);
        return l ? (
          <p key={id} className="wb-divinity-text">
            <b>{l.name}</b> {l.description}
          </p>
        ) : null;
      })}
      {flash && (
        <label className="wb-divinity-flash">
          <span>
            <b>
              Flash: {flash.name}{" "}
              {t.part === 1 ? (
                <em className="wb-counted">คิดแล้ว · ตัวคูณแยก ×1.84</em>
              ) : t.part === 8 ? (
                <em className="wb-counted">คิดแล้ว · Final DMG +84%</em>
              ) : (
                <em className="wb-not-counted">ไม่ได้คิด</em>
              )}
            </b>
            <small>
              {lightAllowed(data, piece)
                ? t.part === 1
                  ? `${flash.tooltip} · คิดเป็นตัวคูณแยก ×1.84 6 วิ ทุก ~12–15 วิ (วัดแล้ว) สลับได้ในเอฟเฟกต์ระหว่างสู้`
                  : t.part === 8
                  ? `${flash.tooltip} · คิดเป็น Final DMG +84% 10 วิ ทุก ~24 วิ เมื่อธาตุเป้าตรง (วัดแล้ว) สลับได้ในเอฟเฟกต์ระหว่างสู้`
                  : flash.tooltip
                : "เปิดได้เมื่อเป็นตำนาน Lv.7"}
            </small>
          </span>
          <input
            type="checkbox"
            aria-label="เปิด Flash"
            disabled={!lightAllowed(data, piece)}
            checked={piece.light}
            onChange={(e) => onChange({ ...piece, light: e.target.checked })}
          />
        </label>
      )}
      <button
        className="wb-button quiet"
        disabled={!base || same(base, piece)}
        onClick={() => base && onChange(structuredClone(base))}
      >
        <RotateCcw size={14} />
        คืนค่าชิ้นนี้
      </button>
      {!slots && (
        <p className="wb-divinity-text">
          <Info size={13} /> เลเวลนี้ยังไม่มีสเตทรอง
        </p>
      )}
    </div>
  );
}
