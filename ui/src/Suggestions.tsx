import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Info, Trophy } from "lucide-react";
import type { BuildInput, Catalog, EngineModule } from "./types";
import { ENCHANT_CITY_NOTE, NO_EFFECT_PCT } from "./enchant-ranking";
import {
  AVAILABILITY_LABEL,
  CATEGORY_LABEL,
  filterRows,
  runSuggestions,
  type SuggestCategory,
  type SuggestOutcome,
  type SuggestRow,
} from "./suggest-ranking";

const OPTS = { seconds: 60, stacks: "timeline" as const };
const pct = (v: number) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}%`;
const tone = (v: number) => (v > NO_EFFECT_PCT ? "gain" : v < -NO_EFFECT_PCT ? "loss" : "");
const FILTERS: (SuggestCategory | "all")[] = ["all", "enchant", "card", "divinity", "refine"];

/** Last finished run: closing and reopening with the same trial shows it at once. */
let lastRun: { catalog: Catalog; key: string; outcome: SuggestOutcome } | null = null;

/**
 * One list of upgrades ranked by DPM % against the trial: Enchant, cards,
 * Divinity and refine +1, best change of each slot/row/hole. Same target,
 * buffs, attack rate, preset and 60 s timeline as the trial. Fills in as it
 * runs and can be stopped; what was measured so far stays usable.
 */
export function Suggestions({
  api,
  catalog,
  trial,
  target,
  slotName,
  onApply,
}: {
  api: EngineModule;
  catalog: Catalog;
  trial: BuildInput;
  target: string;
  slotName: (slot: string) => string;
  onApply: (build: BuildInput, label: string, pct: number) => void;
}) {
  const key = JSON.stringify([target, trial]);
  const cached = lastRun?.catalog === catalog && lastRun.key === key ? lastRun.outcome : null;
  const [outcome, setOutcome] = useState<SuggestOutcome | null>(cached),
    [partial, setPartial] = useState<SuggestRow[]>([]),
    [progress, setProgress] = useState({ done: 0, total: 0, step: "" }),
    [error, setError] = useState(""),
    [filter, setFilter] = useState<SuggestCategory | "all">("all"),
    [attempt, setAttempt] = useState(0);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => {
    if (cached) return;
    const control = new AbortController();
    stop.current = control;
    setOutcome(null);
    setPartial([]);
    setError("");
    setProgress({ done: 0, total: 0, step: "" });
    // Debounced so the sheet opens before the first engine run blocks a slice.
    const timer = setTimeout(async () => {
      try {
        const out = await runSuggestions({
          catalog,
          trial,
          slotName,
          signal: control.signal,
          sim: (b) => api.simulate(b, { targetId: target }, OPTS, catalog),
          onProgress: (p) => {
            if (stop.current !== control) return;
            setProgress({ done: p.done, total: p.total, step: p.step });
            if (p.rows) setPartial(p.rows);
          },
        });
        if (stop.current !== control) return;
        if (!out.cancelled) lastRun = { catalog, key, outcome: out };
        setOutcome(out);
      } catch (e) {
        if (stop.current === control) setError(String(e).replace(/^Error: /, ""));
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      control.abort();
      if (stop.current === control) stop.current = null;
    };
    // `cached` and `slotName` are read for this run only; `key` already covers trial and target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, catalog, key, attempt]);

  const running = !outcome && !error;
  const rows = outcome?.rows ?? partial;
  const shown = filterRows(rows, filter);
  const best = rows[0];
  const count = (f: SuggestCategory | "all") => filterRows(rows, f).length;
  const targetName = catalog.targets.find((t) => t.id === target)?.name ?? target;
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
          <div className="wb-suggest-running">
            <div className="wb-rank-progress" role="status">
              <span>
                {progress.step || "เตรียม"} {progress.done}/{progress.total || "…"}
              </span>
              <i>
                <b style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 4}%` }} />
              </i>
            </div>
            <button className="wb-button" onClick={() => stop.current?.abort()}>
              หยุด
            </button>
          </div>
        ) : (
          <>
            {outcome?.cancelled && (
              <div className="wb-suggest-running">
                <p className="wb-rank-note">
                  <Info size={13} />
                  หยุดแล้ว · แสดงเท่าที่ลองไป {progress.done}/{progress.total} (ยังไม่ครบทุกหมวด)
                </p>
                <button className="wb-button" onClick={() => setAttempt((n) => n + 1)}>
                  คำนวณใหม่
                </button>
              </div>
            )}
            {!outcome?.cancelled && (
              <p className={`wb-rank-headline ${best ? "gain" : ""}`}>
                <Trophy size={16} />
                {best
                  ? `เริ่มที่: ${best.option.label} ${pct(best.totalPct)} DPM`
                  : "ไม่พบตัวเลือกที่เพิ่ม DPM ในชุดนี้"}
              </p>
            )}
          </>
        )}
        {shown.length > 0 && (
          <ol className="wb-rank-list">
            {shown.map((r, i) => (
              <SuggestItem key={r.option.group} r={r} place={i + 1} onApply={onApply} />
            ))}
          </ol>
        )}
        {!running && !error && !shown.length && best && (
          <p className="wb-rank-note">
            <Info size={13} />
            หมวดนี้ไม่มีตัวเลือกที่เพิ่ม DPM
          </p>
        )}
        {outcome && (
          <>
            {outcome.capped.length > 0 && (
              <p className="wb-rank-note">
                <Info size={13} />
                ชนเพดานต่อฮิตอยู่แล้ว: {outcome.capped.join(", ")} · สเตทที่เพิ่มไม่ช่วยส่วนนี้
              </p>
            )}
            {outcome.failed.length > 0 && (
              <details className="wb-rank-flat">
                <summary>
                  คำนวณไม่ได้ {outcome.failed.length} ตัวเลือก
                  <ChevronDown size={14} />
                </summary>
                {outcome.failed.map((r) => (
                  <p key={r.option.key}>
                    {r.option.where} · {r.option.label}: {r.error}
                  </p>
                ))}
              </details>
            )}
            <details className="wb-rank-flat">
              <summary>
                วิธีคิดและสิ่งที่ไม่ได้นับ
                <ChevronDown size={14} />
              </summary>
              <p>ลองทีละอย่างเทียบกับชุดทดลอง % จึงไม่บวกกันตรง ๆ · ใช้แล้วเปิดใหม่เพื่อดูอันดับถัดไป</p>
              <p>รีไฟน์ลอง +1 เท่านั้น · ไม่รวมอัปเกรดอุปกรณ์และการเปลี่ยนไอเท็ม</p>
              <p>Enchant ลองทุกสเตทต่อช่อง ใช้ค่าสูงสุดจากเมืองที่แนะนำได้ ในเลเวลเดิมของช่อง · "เป้าหมาย" = ต้องสุ่มให้ได้</p>
              <p>
                การ์ดนับสเตทคงที่ที่ดาว 0 (และ ★ ของใบที่ใส่อยู่) · ยังไม่มีข้อมูลการ์ดในคลัง จึงขึ้น "ในแค็ตตาล็อก"
                · ลองทุกใบหนึ่งช่องต่อชิ้น แล้วลองใบดีสุด 6 ใบในช่องที่เหลือ (approx)
                {outcome.skippedCards > 0 && " · การ์ดเอฟเฟกต์ล้วนที่เอนจินไม่นับถูกข้าม"}
              </p>
              <p>Divinity คงคุณภาพ/เลเวลเดิม · "สเตทรองดีที่สุด" เรียงค่าทีละแถวแล้วใส่แถวบนสุด (greedy) · ชิ้นจากคลังใช้ตามที่มีจริง</p>
              {outcome.noGain > 0 && <p>ไม่แสดง {outcome.noGain} ช่องที่ไม่มีตัวเลือกเพิ่ม DPM</p>}
            </details>
          </>
        )}
        <p className="wb-rank-note">
          <Info size={13} />
          {ENCHANT_CITY_NOTE}
        </p>
        <p className="wb-rank-note">
          <Info size={13} />
          อันดับขึ้นกับเป้าที่เลือก โดยเฉพาะแถว "เฉพาะเป้านี้" (โบนัสเผ่า/ธาตุ) · ค่า RED ของบอส Lv.170
          ยังไม่มีในข้อมูล (ตารางถึง Lv.160) จึงเริ่มที่ Phreeoni Lv.160
        </p>
      </div>
      <div className="wb-rank-controls">
        <div className="wb-rank-segment wb-suggest-filters" role="group" aria-label="หมวด">
          {FILTERS.map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === "all" ? "ทั้งหมด" : CATEGORY_LABEL[f]}
              <small>{count(f)}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SuggestItem({
  r,
  place,
  onApply,
}: {
  r: SuggestRow;
  place: number;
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
    <li className="wb-rank-item wb-suggest-item">
      <span className="wb-rank-place">{place}</span>
      <div className="wb-rank-body">
        <span className="wb-suggest-where">
          <em className={`wb-suggest-chip ${option.category}`}>{CATEGORY_LABEL[option.category]}</em>
          {option.where}
        </span>
        <b>{option.label}</b>
        <small>{option.detail}</small>
        <span className="wb-rank-split">
          {parts.map(([label, v]) => (
            <span key={label} className={tone(v)}>
              {label} {pct(v)}
            </span>
          ))}
          {option.availability && (
            <em className={`wb-suggest-tag ${option.availability}`}>{AVAILABILITY_LABEL[option.availability]}</em>
          )}
          {option.targetOnly && (
            <em className="wb-suggest-tag target" title="โบนัสเผ่า/ธาตุ ใช้ได้เฉพาะเป้าแบบนี้">
              เฉพาะเป้านี้
            </em>
          )}
          {option.greedy && <em className="wb-approx">approx</em>}
          {cap && (
            <em className="wb-cap-badge" title="ฮิตส่วนนี้ชนเพดาน 12,499,999,744 ต่อครั้ง ส่วนที่เพิ่มจึงถูกตัด">
              ชนเพดาน · {cap.label} {Math.round(cap.share * 100)}% ของฮิต
            </em>
          )}
          {option.caution && <em className="wb-cap-badge">{option.caution}</em>}
        </span>
      </div>
      <strong className={tone(r.totalPct)}>{pct(r.totalPct)}</strong>
      <button
        className="wb-button primary wb-rank-apply"
        aria-label={`ใช้ ${option.where} ${option.label}`}
        onClick={() => onApply(option.build, option.label, r.totalPct)}
      >
        ใช้
      </button>
    </li>
  );
}
