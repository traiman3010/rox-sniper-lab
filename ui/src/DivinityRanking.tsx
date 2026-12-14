import React, { useEffect, useState } from "react";
import { ChevronDown, Info, Trophy } from "lucide-react";
import type { BuildInput, Catalog, EngineModule, SimResult } from "./types";
import {
  NO_EFFECT_PCT,
  alreadyCapped,
  scoreOption,
  sortRows,
  type RankOption,
  type RankRow,
} from "./enchant-ranking";
import { RankItem } from "./EnchantRanking";
import { NOT_COUNTED, PART_NAMES, deputyCount, typeOf } from "./divinity";
import {
  comboOption,
  deputyOptions,
  partLabel,
  pieceOptions,
  poolsOf,
  rowProbes,
} from "./divinity-ranking";

const OPTS = { seconds: 60, stacks: "timeline" as const };
const ZERO = { normal: 0, falcon: 0, other: 0 };
const PARTS = [1, 2, 3, 4, 5, 6, 7, 8];
const pct = (v: number) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}%`;
type Scope = number | "all";
/** "piece" = whole-piece candidates; a number = one deputy row. */
type Mode = "piece" | number;

/**
 * Ranks Divinity candidates against the trial: for one slot (whole piece or
 * one deputy row) or the best change of every slot plus a greedy combo. Same
 * target, buffs, attack rate, preset and 60 s timeline as the trial; runs in
 * short slices with progress, like the Enchant ranking.
 */
export function DivinityRanking({
  api,
  catalog,
  trial,
  target,
  initialPart,
  onApply,
}: {
  api: EngineModule;
  catalog: Catalog;
  trial: BuildInput;
  target: string;
  initialPart: Scope;
  onApply: (build: BuildInput, label: string, pct: number) => void;
}) {
  const d = catalog.divinity!;
  const [scope, setScope] = useState<Scope>(initialPart),
    [mode, setMode] = useState<Mode>("piece"),
    [rows, setRows] = useState<RankRow[]>([]),
    [combo, setCombo] = useState<RankRow | null>(null),
    [progress, setProgress] = useState({ done: 0, total: 0, step: "" }),
    [error, setError] = useState(""),
    [finished, setFinished] = useState(false),
    [capped, setCapped] = useState<string[]>([]);
  const piece = typeof scope === "number" ? trial.divinity!.find((p) => p.part === scope) : undefined;
  const rowCount = piece ? deputyCount(d, piece.typeId, piece.level) : 0;
  useEffect(() => {
    let cancelled = false;
    setRows([]);
    setCombo(null);
    setError("");
    setFinished(false);
    setProgress({ done: 0, total: 0, step: "" });
    const sim = (b: BuildInput) => api.simulate(b, { targetId: target }, OPTS, catalog);
    let done = 0, total = 0;
    /** Runs builds in ~14 ms slices; a failed run gives its error text. */
    const run = (builds: BuildInput[], step: string) =>
      new Promise<(SimResult | string)[]>((resolve) => {
        const out: (SimResult | string)[] = [];
        const slice = () => {
          if (cancelled) return;
          const start = performance.now();
          while (out.length < builds.length && performance.now() - start < 14) {
            try {
              out.push(sim(builds[out.length]));
            } catch (e) {
              out.push(String(e).replace(/^Error: /, ""));
            }
            done++;
          }
          setProgress({ done, total, step });
          if (out.length < builds.length) setTimeout(slice, 0);
          else resolve(out);
        };
        slice();
      });
    const score = (options: RankOption[], results: (SimResult | string)[], ref: SimResult) =>
      options.map((o, i) => {
        const r = results[i];
        return typeof r === "string"
          ? { option: o, totalPct: 0, split: ZERO, cap: null, error: r }
          : scoreOption(o, ref, r);
      });
    // Debounced: a quick scope/mode change does not start a run it would cancel.
    const timer = setTimeout(async () => {
      let ref: SimResult;
      try {
        ref = sim(trial);
      } catch (e) {
        setError(String(e).replace(/^Error: /, ""));
        return;
      }
      setCapped(alreadyCapped(ref));
      if (typeof scope === "number" && mode !== "piece") {
        const options = deputyOptions(d, trial, scope, mode);
        total = options.length;
        const results = await run(options.map((o) => o.build), "ลองสเตทรอง");
        if (cancelled) return;
        setRows(sortRows(score(options, results, ref)));
        setFinished(true);
        return;
      }
      const parts = scope === "all" ? PARTS : [scope];
      // 1) value of each deputy row of the pools in use (one probe piece per pool)
      const probes = poolsOf(d, trial, parts)
        .map((pool) => rowProbes(d, trial, pool))
        .filter((p): p is NonNullable<typeof p> => !!p);
      total = probes.reduce((n, p) => n + p.rows.length + 1, 0) + parts.length * 4;
      const values = new Map<number, Map<number, number>>();
      for (const p of probes) {
        const results = await run([p.empty, ...p.rows.map((r) => r.build)], "วัดค่าสเตทรองแต่ละแถว");
        if (cancelled) return;
        const at = (r: SimResult | string) => (typeof r === "string" ? NaN : r.total);
        const empty = at(results[0]);
        values.set(p.pool, new Map(p.rows.map((r, i) => [r.id, at(results[i + 1]) - empty || 0])));
      }
      // 2) whole-piece candidates of each slot
      const perPart = parts.map((part) => {
        const pool = typeOf(d, trial.divinity!.find((p) => p.part === part)!.typeId)?.deputyPool ?? 0;
        return { part, options: pieceOptions(d, trial, part, values.get(pool) ?? new Map()) };
      });
      const options = perPart.flatMap((p) => p.options);
      total = done + options.length + (scope === "all" ? 1 : 0);
      const results = await run(options.map((o) => o.build), "ลองตัวเลือก");
      if (cancelled) return;
      const scored = score(options, results, ref);
      if (scope !== "all") {
        setRows(sortRows(scored));
        setFinished(true);
        return;
      }
      // 3) best change of every slot, then all of them together (greedy)
      let i = 0;
      const best = perPart.map(({ part, options }) => {
        const top = sortRows(scored.slice(i, (i += options.length)))[0];
        return { ...top, option: { ...top.option, key: `${part}:${top.option.key}`, label: `${partLabel(part)} · ${top.option.label}` } };
      });
      const c = comboOption(trial, best);
      if (c) {
        const [r] = await run([c.build], "ลองรวมทุกช่อง");
        if (cancelled) return;
        setCombo(score([c], [r], ref)[0]);
      }
      setRows(sortRows(best));
      setFinished(true);
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, catalog, trial, target, scope, mode, d]);
  const running = !finished;
  const ok = rows.filter((r) => !r.error);
  const moving = ok.filter((r) => r.option.current || Math.abs(r.totalPct) >= NO_EFFECT_PCT);
  const flat = ok.filter((r) => !r.option.current && Math.abs(r.totalPct) < NO_EFFECT_PCT);
  const failed = rows.filter((r) => r.error);
  const best = moving[0];
  const targetName = catalog.targets.find((t) => t.id === target)?.name ?? target;
  const pick = (s: Scope) => {
    setScope(s);
    setMode("piece");
  };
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
              {progress.step || "เตรียม"} {progress.done}/{progress.total || "…"}
            </span>
            <i>
              <b style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 4}%` }} />
            </i>
          </div>
        ) : (
          <>
            {scope === "all" ? (
              combo && !combo.error ? (
                <div className="wb-rank-combo">
                  <p className={`wb-rank-headline ${combo.totalPct >= NO_EFFECT_PCT ? "gain" : ""}`}>
                    <Trophy size={16} />
                    <span>
                      รวมตัวที่ดีที่สุดทุกช่อง {pct(combo.totalPct)} DPM
                      <small>{combo.option.detail}</small>
                    </span>
                  </p>
                  <button
                    className="wb-button primary"
                    onClick={() => onApply(combo.option.build, combo.option.label, combo.totalPct)}
                  >
                    ใช้ทั้งหมด
                  </button>
                </div>
              ) : (
                <p className="wb-rank-headline">
                  <Trophy size={16} />
                  Divinity ตอนนี้ดีที่สุดแล้วในตัวเลือกที่ลอง
                </p>
              )
            ) : (
              best && (
                <p className={`wb-rank-headline ${best.option.current ? "" : "gain"}`}>
                  <Trophy size={16} />
                  {best.option.current || best.totalPct < NO_EFFECT_PCT
                    ? "ตัวเลือกตอนนี้ดีที่สุดแล้ว"
                    : `ดีที่สุด: ${best.option.label} ${pct(best.totalPct)} DPM`}
                </p>
              )
            )}
            {scope === "all" && <h3 className="wb-rank-subhead">ตัวที่ดีที่สุดของแต่ละช่อง (ลองทีละช่อง)</h3>}
            <ol className="wb-rank-list">
              {moving.map((r, i) => (
                <RankItem key={r.option.key} r={r} place={i + 1} set={false} onApply={onApply} />
              ))}
            </ol>
            {capped.length > 0 && (
              <p className="wb-rank-note">
                <Info size={13} />
                ชนเพดานต่อฮิตอยู่แล้วทุกตัวเลือก: {capped.join(", ")} · สเตทที่เพิ่มไม่ช่วยส่วนนี้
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
            <details className="wb-rank-flat">
              <summary>
                ไม่ได้คิด: ป้าย เซตป้าย และ Flash ช่อง 2–7
                <ChevronDown size={14} />
              </summary>
              {NOT_COUNTED.map((n) => (
                <p key={n.name}>
                  <b>{n.name}</b> · {n.why}
                </p>
              ))}
            </details>
            <p className="wb-rank-note">
              <Info size={13} />
              คงคุณภาพและเลเวลเดิมของชิ้น · "สเตทรองดีที่สุด" เรียงค่าของแต่ละแถวทีละแถว
              แล้วใส่แถวบนสุด (greedy ไม่ได้ลองทุกชุดผสม · เป็นเป้าหมายถ้าสุ่มสเตทรองได้ตามนี้) · ชิ้นจากคลังใช้ตามที่มีจริง ·
              Flash ช่อง 8 นับเมื่อธาตุเป้าตรงธาตุ Enhance สูงสุด
              {scope === "all" && " · รวมทุกช่อง = ตัวที่ดีที่สุดของแต่ละช่องใส่พร้อมกันแล้ววัดใหม่"}
            </p>
          </>
        )}
      </div>
      <div className="wb-rank-controls">
        <div className="wb-rank-segment wb-rank-parts" role="group" aria-label="ช่อง Divinity">
          <button aria-pressed={scope === "all"} onClick={() => pick("all")}>
            ทุกช่อง
          </button>
          {PARTS.map((p) => (
            <button key={p} aria-pressed={scope === p} title={PART_NAMES[p]} aria-label={`ช่อง ${p} ${PART_NAMES[p]}`} onClick={() => pick(p)}>
              {p}
            </button>
          ))}
        </div>
        {typeof scope === "number" && (
          <div className="wb-rank-segment rows" role="group" aria-label="ขอบเขตในชิ้น">
            <button aria-pressed={mode === "piece"} onClick={() => setMode("piece")}>
              ทั้งชิ้น
            </button>
            {Array.from({ length: rowCount }, (_, i) => (
              <button key={i} aria-pressed={mode === i} aria-label={`สเตทรองแถว ${i + 1}`} onClick={() => setMode(i)}>
                แถว {i + 1}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
