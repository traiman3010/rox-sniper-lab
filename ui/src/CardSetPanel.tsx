// Card set effects of the trial build: complete sets (effect on), sets one or more cards short
// (effect off, with the missing cards), and what changed against the base build.
import React from "react";
import { Check, Layers, X } from "lucide-react";
import type { BuildInput, Catalog } from "./types";
import { cardSetStatus, type CardSetStatus } from "./card-sets";

const LABELS: Record<string, string> = {
  "First Ultraman Card + Ultraman Taro Card + Alien Pedant Card + Alien Adacic Card": "Ultraman 4 ใบ",
};
/** "Atlas Card [Day] + Atlas Card [Night]" -> "Atlas". */
export function shortSetName(name: string) {
  if (LABELS[name]) return LABELS[name];
  const first = name.split(" + ")[0] ?? name;
  const short = first.replace(/\s*\[[^\]]*\]/g, "").replace(/\s+Card$/i, "").trim();
  return name.includes(" + ") ? short : first.trim();
}

function Row({ s, tag }: { s: CardSetStatus; tag?: "new" | "lost" }) {
  const missing = s.members.filter((m) => !m.worn);
  return (
    <details className={`wb-set-row ${s.complete ? "on" : "off"}${tag === "lost" ? " lost" : ""}`}>
      <summary>
        <span className="wb-set-icon">{s.complete ? <Check size={14} /> : <X size={14} />}</span>
        <span className="wb-set-text">
          <b>
            {shortSetName(s.name)}{" "}
            <span className="wb-set-count">
              {s.have}/{s.need}
            </span>
            {tag === "new" && <span className="wb-set-chip new">ใหม่ (ฐานไม่มี)</span>}
            {tag === "lost" && <span className="wb-set-chip lost">หลุดเซต (ฐานครบ)</span>}
          </b>
          <small>
            {s.complete
              ? s.model.note
              : `ขาด ${missing.map((m) => m.name).join(", ")} · เอฟเฟกต์ยังไม่ทำงาน`}
          </small>
        </span>
        {s.complete && (
          <span className={`wb-set-chip ${s.counted ? "counted" : "text"}`}>
            {s.counted ? "คิดในดาเมจแล้ว" : "แสดงข้อความ"}
          </span>
        )}
      </summary>
      <p className="wb-set-bonus">{s.bonus || "ไม่มีข้อความโบนัสในแค็ตตาล็อก"}</p>
    </details>
  );
}

export function CardSetPanel({ trial, base, catalog }: { trial: BuildInput; base: BuildInput; catalog: Catalog }) {
  const now = cardSetStatus(trial, catalog);
  const before = new Set(cardSetStatus(base, catalog).filter((s) => s.complete).map((s) => s.id));
  const nowDone = new Set(now.filter((s) => s.complete).map((s) => s.id));
  const done = now.filter((s) => s.complete);
  const partial = now.filter((s) => !s.complete);
  return (
    <section className="wb-card-sets" aria-label="เอฟเฟกต์เซตการ์ด">
      <h3>
        <Layers size={15} /> เอฟเฟกต์เซตการ์ด
        <small>
          ครบ {done.length} เซต{partial.length ? ` · ไม่ครบ ${partial.length}` : ""} · ตามการ์ดที่ใส่ในชุดทดลอง
        </small>
      </h3>
      {!now.length && <p className="wb-set-empty">การ์ดที่ใส่อยู่ไม่มีเซต</p>}
      {done.map((s) => (
        <Row key={s.id} s={s} tag={before.has(s.id) ? undefined : "new"} />
      ))}
      {partial.map((s) => (
        <Row key={s.id} s={s} tag={before.has(s.id) && !nowDone.has(s.id) ? "lost" : undefined} />
      ))}
    </section>
  );
}
