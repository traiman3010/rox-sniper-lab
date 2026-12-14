import React, { useEffect, useState } from "react";
import { Check, ChevronDown, Info, Trophy } from "lucide-react";
import type { BuildInput, Catalog, EngineModule, SimResult } from "./types";
import {
  ENCHANT_CITY_NOTE,
  NO_EFFECT_PCT,
  alreadyCapped,
  pieceOptions,
  scoreOption,
  setOptions,
  sortRows,
  type RankRow,
  type RowChoice,
} from "./enchant-ranking";

const OPTS = { seconds: 60, stacks: "timeline" as const };
const ZERO = { normal: 0, falcon: 0, other: 0 };
const pct = (v: number, digits = 2) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
const tone = (v: number) =>
  v > NO_EFFECT_PCT ? "gain" : v < -NO_EFFECT_PCT ? "loss" : "";

/**
 * Ranks every valid Enchant option for one row (or all rows) of the open
 * piece, or one option across all eligible pieces. Same target, buffs, attack
 * rate, preset and 60 s timeline as the trial; computed in short slices so the
 * page stays responsive, with progress.
 */
export function EnchantRanking({
  api,
  catalog,
  trial,
  target,
  slot,
  slotName,
  initialRow,
  onApply,
}: {
  api: EngineModule;
  catalog: Catalog;
  trial: BuildInput;
  target: string;
  slot: string;
  slotName: string;
  initialRow: RowChoice;
  onApply: (build: BuildInput, label: string, pct: number) => void;
}) {
  const [mode, setMode] = useState<"piece" | "set">("piece"),
    [row, setRow] = useState<RowChoice>(initialRow),
    [rows, setRows] = useState<RankRow[]>([]),
    [progress, setProgress] = useState({ done: 0, total: 0 }),
    [error, setError] = useState(""),
    [capped, setCapped] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    setRows([]);
    setError("");
    setProgress({ done: 0, total: 0 });
    // Debounced: a quick row/mode change does not start a run it would cancel.
    const timer = setTimeout(() => {
      let ref: SimResult;
      const options =
        mode === "piece"
          ? pieceOptions(catalog, trial, slot, row)
          : setOptions(catalog, trial, row);
      try {
        ref = api.simulate(trial, { targetId: target }, OPTS, catalog);
      } catch (e) {
        setError(String(e).replace(/^Error: /, ""));
        return;
      }
      setCapped(alreadyCapped(ref));
      const out: RankRow[] = [];
      let i = 0;
      const slice = () => {
        if (cancelled) return;
        const start = performance.now();
        while (i < options.length && performance.now() - start < 14) {
          const o = options[i++];
          try {
            out.push(
              scoreOption(
                o,
                ref,
                o.current
                  ? ref
                  : api.simulate(o.build, { targetId: target }, OPTS, catalog),
              ),
            );
          } catch (e) {
            out.push({
              option: o,
              totalPct: 0,
              split: ZERO,
              cap: null,
              error: String(e).replace(/^Error: /, ""),
            });
          }
        }
        setProgress({ done: i, total: options.length });
        if (i < options.length) setTimeout(slice, 0);
        else setRows(sortRows(out));
      };
      slice();
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, catalog, trial, target, slot, mode, row]);
  const running = progress.total === 0 || progress.done < progress.total;
  const ok = rows.filter((r) => !r.error);
  const moving = ok.filter(
    (r) => r.option.current || Math.abs(r.totalPct) >= NO_EFFECT_PCT,
  );
  const flat = ok.filter(
    (r) => !r.option.current && Math.abs(r.totalPct) < NO_EFFECT_PCT,
  );
  const failed = rows.filter((r) => r.error);
  const best = moving[0];
  const targetName =
    catalog.targets.find((t) => t.id === target)?.name ?? target;
  return (
    <div className="wb-rank">
      <div className="wb-rank-scroll">
        <p className="wb-rank-context">
          <span className="wb-approx">approx</span>
          {targetName} · 60 วิ · บัฟ ความเร็วยิง และพรีเซตเดียวกับชุดทดลอง
        </p>
        {error ? (
          <p className="wb-rank-error">
            <Info size={15} />
            {error}
          </p>
        ) : running ? (
          <div className="wb-rank-progress" role="status">
            <span>
              กำลังลอง {progress.done}/{progress.total || "…"} ตัวเลือก
            </span>
            <i>
              <b
                style={{
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 4}%`,
                }}
              />
            </i>
          </div>
        ) : (
          <>
            {best && (
              <p className={`wb-rank-headline ${best.option.current ? "" : "gain"}`}>
                <Trophy size={16} />
                {best.option.current || best.totalPct < NO_EFFECT_PCT
                  ? "ตัวเลือกตอนนี้ดีที่สุดแล้ว"
                  : `ดีที่สุด: ${best.option.label}${mode === "set" ? " ทุกชิ้น" : ""} ${pct(best.totalPct)} DPM`}
              </p>
            )}
            <ol className="wb-rank-list">
              {moving.map((r, i) => (
                <RankItem
                  key={r.option.key}
                  r={r}
                  place={i + 1}
                  set={mode === "set"}
                  onApply={onApply}
                />
              ))}
            </ol>
            {capped.length > 0 && (
              <p className="wb-rank-note">
                <Info size={13} />
                ชนเพดานต่อฮิตอยู่แล้วทุกตัวเลือก: {capped.join(", ")} ·
                สเตทที่เพิ่มไม่ช่วยส่วนนี้
              </p>
            )}
            {flat.length > 0 && (
              <details className="wb-rank-flat">
                <summary>
                  ไม่มีผลต่อดาเมจ {flat.length} ตัวเลือก
                  <ChevronDown size={14} />
                </summary>
                <p>{flat.map((r) => r.option.label).join(" · ")}</p>
              </details>
            )}
            {failed.length > 0 && (
              <details className="wb-rank-flat">
                <summary>
                  คำนวณไม่ได้ {failed.length} ตัวเลือก
                  <ChevronDown size={14} />
                </summary>
                {failed.map((r) => (
                  <p key={r.option.key}>
                    {r.option.label}: {r.error}
                  </p>
                ))}
              </details>
            )}
            <p className="wb-rank-note">
              <Info size={13} />
              ค่าประมาณ: ตัวคูณ DEX/P.ATK ของ Large วัดเมื่อ 14 ต.ค.
              แต่ละสเตทใช้เมืองที่ให้ค่าสูงสุดในเลเวลเดิมของช่อง
              (ช่องว่างใช้ Lv.15)
            </p>
            <p className="wb-rank-note">
              <Info size={13} />
              {ENCHANT_CITY_NOTE}
            </p>
          </>
        )}
      </div>
      <div className="wb-rank-controls">
        <div className="wb-rank-segment" role="group" aria-label="ขอบเขต">
          <button aria-pressed={mode === "piece"} onClick={() => setMode("piece")}>
            {slotName}
          </button>
          <button aria-pressed={mode === "set"} onClick={() => setMode("set")}>
            ทั้งชุด
          </button>
        </div>
        <div className="wb-rank-segment rows" role="group" aria-label="ช่อง Enchant">
          {([0, 1, 2, "all"] as RowChoice[]).map((r) => (
            <button key={r} aria-pressed={row === r} onClick={() => setRow(r)}>
              {r === "all" ? "ทุกช่อง" : `ช่อง ${r + 1}`}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function RankItem({
  r,
  place,
  set,
  onApply,
}: {
  r: RankRow;
  place: number;
  set: boolean;
  onApply: (build: BuildInput, label: string, pct: number) => void;
}) {
  const { option, split, cap } = r;
  const parts = (
    [
      ["ธรรมดา", split.normal],
      ["นก", split.falcon],
      ["อื่น", split.other],
    ] as const
  ).filter(([, v]) => Math.abs(v) >= 0.005);
  return (
    <li className={`wb-rank-item ${option.current ? "is-current" : ""}`}>
      <span className="wb-rank-place">{place}</span>
      <div className="wb-rank-body">
        <b>
          {option.label}
          {set && <small> ทุกชิ้น</small>}
        </b>
        <small>{option.detail}</small>
        <span className="wb-rank-split">
          {parts.length
            ? parts.map(([label, v]) => (
                <span key={label} className={tone(v)}>
                  {label} {pct(v)}
                </span>
              ))
            : !option.current && <span>ไม่ต่างจากตอนนี้</span>}
          {cap && (
            <em
              className="wb-cap-badge"
              title="ฮิตส่วนนี้ชนเพดาน 12,499,999,744 ต่อครั้ง ส่วนที่เพิ่มจึงถูกตัด"
            >
              ชนเพดาน · {cap.label} {Math.round(cap.share * 100)}% ของฮิต
            </em>
          )}
        </span>
      </div>
      <strong className={tone(r.totalPct)}>
        {option.current ? "ตอนนี้" : pct(r.totalPct)}
      </strong>
      {option.current ? (
        <span className="wb-rank-now">
          <Check size={16} />
        </span>
      ) : (
        <button
          className="wb-button primary wb-rank-apply"
          aria-label={`ใช้ ${option.label}${set ? " ทุกชิ้น" : ""}`}
          onClick={() =>
            onApply(option.build, `${option.label}${set ? " ทุกชิ้น" : ""}`, r.totalPct)
          }
        >
          ใช้
        </button>
      )}
    </li>
  );
}
