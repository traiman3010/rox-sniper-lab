import React, { useEffect, useRef, useState } from "react";
import { ArrowDown, ChevronDown, Info, Trophy } from "lucide-react";
import type { BuildInput, Catalog, EngineModule } from "./types";
import {
  BEAST_NOTE,
  METRIC_HINT,
  METRIC_LABEL,
  runBestBuild,
  type BestBuildOutcome,
  type ChangeRow,
  type Metric,
} from "./best-build";
import { OwnedLibrary } from "./OwnedEnchant";

const OPTS = { seconds: 60, stacks: "timeline" as const };
const pct = (v: number) => (Number.isFinite(v) ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}%` : "—");
const tone = (v: number) => (v > 0.005 ? "gain" : v < -0.005 ? "loss" : "");
const big = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(3)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : Math.round(v).toLocaleString("en-US"));
const METRICS: Metric[] = ["normal", "withBeasts"];

/** Last finished run per setup, so reopening shows it at once. */
let lastRun: { catalog: Catalog; key: string; outcome: BestBuildOutcome } | null = null;
/** Last chosen target mode (kept while the page is open). All-around first (owner, 14 Dec 2026). */
let bestMode: "all" | "boss" | "group" = "all";

/**
 * Best Build from what the character owns: cards (gear + bag), the Enchant
 * library with backup rows, and owned Divinity. Separate from "แนะนำ", which
 * suggests things the character does not have.
 */
export function BestBuild({
  api,
  catalog,
  base,
  trial,
  target,
  presetSize,
  slotName,
  onApply,
}: {
  api: EngineModule;
  catalog: Catalog;
  base: BuildInput;
  trial: BuildInput;
  target: string;
  presetSize?: string;
  slotName: (slot: string) => string;
  onApply: (build: BuildInput, label: string) => void;
}) {
  const inv = catalog.owned;
  const groups = redGroupsFor(catalog, presetSize);
  const ownRed = catalog.targets.find((t) => t.id === target)?.red;
  const all = allAroundTargets(catalog, presetSize);
  const [mode, setMode] = useState<"all" | "boss" | "group">(bestMode),
    [red, setRed] = useState(ownRed != null ? ownRed.toFixed(3) : groups[0]?.red ?? ""),
    [metric, setMetric] = useState<Metric>("normal"),
    [sort, setSort] = useState<Metric>("normal"),
    [lockHidden, setLockHidden] = useState(true);
  bestMode = mode;
  const targets =
    mode === "all"
      ? all.groups.map((g) => g.id)
      : mode === "boss"
        ? [target]
        : (groups.find((g) => g.red === red)?.ids ?? []);
  // Only what the search reads: start gear, buffs/combat/rate/spirit of the trial, targets, options.
  const key = JSON.stringify([
    targets,
    metric,
    lockHidden,
    base.gear,
    base.divinity,
    trial.buffs,
    trial.combat,
    trial.attackRate,
    trial.spirit,
  ]);
  const cached = lastRun?.catalog === catalog && lastRun.key === key ? lastRun.outcome : null;
  const [outcome, setOutcome] = useState<BestBuildOutcome | null>(cached),
    [progress, setProgress] = useState({ runs: 0, pass: 0, step: "", gainPct: 0 }),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => {
    if (cached || !inv || !targets.length) return;
    const control = new AbortController();
    stop.current = control;
    setOutcome(null);
    setError("");
    setProgress({ runs: 0, pass: 0, step: "", gainPct: 0 });
    const timer = setTimeout(async () => {
      try {
        const out = await runBestBuild({
          catalog,
          base,
          trial,
          targets,
          metric,
          presetSize,
          lockHidden,
          slotName,
          signal: control.signal,
          sim: (b, t) => api.simulate(b, { targetId: t }, OPTS, catalog),
          onProgress: (p) => stop.current === control && setProgress(p),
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
    // `key` covers every input the search reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, catalog, key, attempt]);

  if (!inv)
    return (
      <div className="wb-rank">
        <div className="wb-rank-scroll">
          <p className="wb-rank-error">
            <Info size={15} />
            ไม่มีไฟล์ตัวละคร (local-character.json) จึงไม่รู้ว่ามีของอะไร · Best Build ใช้ไม่ได้
          </p>
        </div>
      </div>
    );
  const running = !outcome && !error;
  const rows = outcome ? [...outcome.rows].sort((a, b) => (b.gain[sort] || 0) - (a.gain[sort] || 0)) : [];
  const buffNames = trial.buffs.map((id) => catalog.buffs.find((b) => b.id === id)?.label ?? id);
  const estimate = targets.length > 1 ? ` · ${targets.length} เป้า ใช้เวลาประมาณ ${Math.round(targets.length * 10)} วิ` : "";
  return (
    <div className="wb-rank">
      <div className="wb-rank-scroll">
        <p className="wb-rank-context">
          <span className="wb-approx">approx</span>
          เริ่มจากของที่ใส่จริง ({catalog.baseline.name}) · บัฟที่ติ๊ก: {buffNames.length ? buffNames.join(", ") : "ไม่มี"} · 60 วิ
        </p>
        <div className="wb-best-controls">
          <div className="wb-rank-segment" role="group" aria-label="เป้า">
            <button
              aria-pressed={mode === "all"}
              disabled={!all.groups.length}
              title="บอส MVP/MINI ทุกตัวขนาดเดียวกับพรีเซต เลเวลสูงสุด · หาชุดเดียวที่ดีกับทุกตัว"
              onClick={() => setMode("all")}
            >
              ทุกบอส{presetSize ? ` ${presetSize}` : ""} (all-around)
            </button>
            <button aria-pressed={mode === "boss"} onClick={() => setMode("boss")}>
              บอสที่เลือก
            </button>
            <button aria-pressed={mode === "group"} disabled={!groups.length} onClick={() => setMode("group")}>
              กลุ่ม RED
            </button>
          </div>
          {mode === "group" && (
            <label className="wb-best-select">
              <span>RED</span>
              <select aria-label="กลุ่ม RED" value={red} onChange={(e) => setRed(e.target.value)}>
                {groups.map((g) => (
                  <option key={g.red} value={g.red}>
                    {g.red} · {g.ids.length} เป้า ({g.names[0]}
                    {g.ids.length > 1 ? " ฯลฯ" : ""})
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="wb-rank-segment" role="group" aria-label="ค้นหาตาม">
            {METRICS.map((m) => (
              <button
                key={m}
                aria-pressed={metric === m}
                title={METRIC_HINT[m]}
                onClick={() => {
                  setMetric(m);
                  setSort(m);
                }}
              >
                ค้นหาตาม{METRIC_LABEL[m]}
              </button>
            ))}
          </div>
          <label className="wb-best-check">
            <input type="checkbox" checked={lockHidden} onChange={(e) => setLockHidden(e.target.checked)} />
            ไม่ถอดการ์ดที่มีเอฟเฟกต์ที่ engine ยังไม่คิด
          </label>
        </div>
        {mode === "all" && (
          <p className="wb-rank-note">
            <Info size={13} />
            all-around: บอส Lv.{all.level} ขนาด {presetSize ?? "ทุกขนาด"} {all.count} ตัว (คิด {all.groups.length} เป้า · ธาตุ+เผ่า+RED เดียวกันให้ผลเท่ากันจึงนับครั้งเดียว) ·
            ค้นหาให้ค่าเฉลี่ยเรขาคณิตของทุกเป้าสูงสุด (บอสไม่กี่ตัวที่ได้มากผิดปกติจะไม่ดึงทั้งชุด) เช่น Divinity ช่อง 8 Flash ที่แรงเฉพาะเป้าธาตุตรงจะถูกชั่งกับบอสธาตุอื่นด้วย ·
            อยากได้ชุดเฉพาะตัวให้กด "บอสที่เลือก"
          </p>
        )}
        {mode === "all" && (
          <details className="wb-rank-flat">
            <summary>
              รายชื่อบอสที่คิด ({all.count} ตัว)
              <ChevronDown size={14} />
            </summary>
            <p>{all.groups.map((g) => g.names.join(" = ")).join(" · ")}</p>
          </details>
        )}
        {mode === "group" && (
          <p className="wb-rank-note">
            <Info size={13} />
            กลุ่ม RED {red}: {groups.find((g) => g.red === red)?.names.join(", ")} · ค้นหาให้ค่าเฉลี่ยของทุกเป้าในกลุ่มสูงสุด
            {presetSize ? ` · เฉพาะเป้าขนาด ${presetSize} ตามพรีเซต` : ""}
          </p>
        )}
        {error ? (
          <p className="wb-rank-error">
            <Info size={15} />
            {error}
          </p>
        ) : running ? (
          <div className="wb-suggest-running">
            <div className="wb-rank-progress" role="status">
              <span>
                รอบ {progress.pass || 1} · {progress.step || "เตรียม"} · ลองแล้ว {progress.runs} ครั้ง
                {progress.gainPct > 0 ? ` · ดีขึ้น ${pct(progress.gainPct)}` : ""}
                {estimate}
              </span>
              <i>
                <b className="wb-best-indeterminate" />
              </i>
            </div>
            <button className="wb-button" onClick={() => stop.current?.abort()}>
              หยุด
            </button>
          </div>
        ) : (
          outcome && <Result outcome={outcome} rows={rows} sort={sort} setSort={setSort} onApply={onApply} retry={() => setAttempt((n) => n + 1)} />
        )}
        <details className="wb-rank-flat">
          <summary>
            Enchant ในคลัง {inv.enchants.length} ชุด · การ์ดในกระเป๋า {inv.bagCards.reduce((n, c) => n + c.amount, 0)} ใบ
            <ChevronDown size={14} />
          </summary>
          <OwnedLibrary catalog={catalog} build={base} presetSize={presetSize} slotName={slotName} />
          <p>
            การ์ดในกระเป๋า:{" "}
            {inv.bagCards.map((c) => `${c.name} ×${c.amount}`).join(", ")}
          </p>
        </details>
        <details className="wb-rank-flat">
          <summary>
            วิธีค้นหาและข้อมูลที่ขาด
            <ChevronDown size={14} />
          </summary>
          <p>
            ใช้เฉพาะของที่มีจริง: อุปกรณ์ที่ใส่ (ไม่เปลี่ยนชิ้น รีไฟน์ อัปเกรด) · การ์ดบนชุด + ในกระเป๋า ตามจำนวนที่มีและช่องที่ใส่ได้ · Enchant
            ในคลังตามชนิด/ช่องอุปกรณ์ ชุดละชิ้นเดียว พร้อมเลือกแถวสำรองทีละแถว · Divinity ที่มีในคลัง
          </p>
          <p>
            Coordinate descent: ลองทุกตัวเลือกของ Enchant, Divinity, การ์ดทีละช่อง และสลับการ์ดระหว่างชิ้น เก็บตัวที่ดีที่สุดแล้ววนซ้ำจนไม่ดีขึ้น ·
            แถวสำรองของ Enchant ลองครบทุกแบบ · ทั้งชุดไม่ได้ลองครบทุกคอมโบ จึงอาจไม่ใช่ค่าสูงสุดจริงทุกกรณี (approx)
          </p>
          <p>% ของแต่ละแถว = เปลี่ยนเฉพาะแถวนั้นจากชุดที่ใส่ จึงไม่บวกกันตรง ๆ · แถวที่ต้องสลับของกันจะรวมเป็นแถวเดียว</p>
          <p>
            การ์ดคิดสเตทคงที่ ★0 · การ์ดเอฟเฟกต์ที่ engine คิด: Fat Tiger, Nian, Faceworm Queen, Time Holder · เซตการ์ดที่คิด (ใส่ครบ = ติด, ไม่ครบ = หาย):
            Ultraman 4 ใบ, Atlas / Dr. Tenma / Hello Kitty / Cinnamoroll / Conqueror, Ranger Cecil, Vesper การ์ด, Christmas 2026 See Through · Divinity
            Flash ช่อง 1 (Spear) และ 8 (Reaper) คิดแล้ว · ไม่คิดโบนัสเซตอุปกรณ์อื่น
          </p>
          {outcome?.locked.length ? <p>ช่องที่ไม่ถอด: {outcome.locked.join(" · ")}</p> : null}
          {[...inv.missing, ...inv.notes, ...(outcome?.notes ?? [])].map((m) => (
            <p key={m}>ขาด/หมายเหตุ: {m}</p>
          ))}
        </details>
        <p className="wb-rank-note">
          <Info size={13} />
          {BEAST_NOTE}
        </p>
      </div>
    </div>
  );
}

function Result({
  outcome,
  rows,
  sort,
  setSort,
  onApply,
  retry,
}: {
  outcome: BestBuildOutcome;
  rows: ChangeRow[];
  sort: Metric;
  setSort: (m: Metric) => void;
  onApply: (build: BuildInput, label: string) => void;
  retry: () => void;
}) {
  const better = outcome.gain[outcome.metric] > 0.005 && !outcome.problems.length;
  return (
    <>
      {outcome.cancelled && (
        <div className="wb-suggest-running">
          <p className="wb-rank-note">
            <Info size={13} />
            หยุดแล้ว · ผลด้านล่างคือที่ดีที่สุดเท่าที่ลองไป
          </p>
          <button className="wb-button" onClick={retry}>
            ค้นหาใหม่
          </button>
        </div>
      )}
      <p className={`wb-rank-headline ${better ? "gain" : ""}`}>
        <Trophy size={16} />
        {better
          ? `Best Build: ${METRIC_LABEL[outcome.metric]} ${pct(outcome.gain[outcome.metric])} · เปลี่ยน ${outcome.rows.reduce((n, r) => n + r.changes.length, 0)} อย่าง`
          : "ของที่ใส่อยู่ดีที่สุดแล้วจากของที่มี"}
      </p>
      <div className="wb-best-table" role="table" aria-label="ดาเมจปัจจุบันเทียบ Best Build">
        <div role="row" className="head">
          <span role="columnheader">เป้า</span>
          {METRICS.map((m) => (
            <span role="columnheader" key={m}>
              {METRIC_LABEL[m]}
            </span>
          ))}
        </div>
        {outcome.targets.map((t) => (
          <div role="row" key={t.id}>
            <span role="cell">{t.name}</span>
            {METRICS.map((m) => {
              const g = (t.best[m] / t.start[m] - 1) * 100;
              return (
                <span role="cell" key={m}>
                  {big(t.start[m])} → <b>{big(t.best[m])}</b> <em className={tone(g)}>{pct(g)}</em>
                </span>
              );
            })}
          </div>
        ))}
        {outcome.targets.length > 1 && (
          <div role="row" className="foot">
            <span role="cell">เฉลี่ย (เรขาคณิต) {outcome.targets.length} เป้า</span>
            {METRICS.map((m) => (
              <span role="cell" key={m}>
                <em className={tone(outcome.gain[m])}>{pct(outcome.gain[m])}</em>
              </span>
            ))}
          </div>
        )}
      </div>
      {outcome.problems.length > 0 && (
        <p className="wb-rank-error">
          <Info size={15} />
          ตรวจของไม่ผ่าน จึงไม่ให้ใช้: {outcome.problems.join(" · ")}
        </p>
      )}
      {rows.length > 0 && (
        <>
          <div className="wb-best-sort" role="group" aria-label="เรียงตาม">
            <span>สิ่งที่ต้องเปลี่ยน · เรียงตาม</span>
            {METRICS.map((m) => (
              <button key={m} aria-pressed={sort === m} onClick={() => setSort(m)}>
                {METRIC_LABEL[m]}
                {sort === m && <ArrowDown size={12} />}
              </button>
            ))}
          </div>
          <ol className="wb-rank-list wb-best-list">
            {rows.map((r, i) => (
              <li className="wb-rank-item wb-best-item" key={r.changes.map((c) => c.key).join("+")}>
                <span className="wb-rank-place">{i + 1}</span>
                <div className="wb-rank-body">
                  {r.changes.map((c) => (
                    <div key={c.key} className="wb-best-change">
                      <span className="wb-suggest-where">
                        <em className={`wb-suggest-chip ${c.kind}`}>{c.kind === "card" ? "การ์ด" : c.kind === "enchant" ? "Enchant" : "Divinity"}</em>
                        {c.where}
                      </span>
                      <small>
                        <s>{c.from}</s>
                      </small>
                      <b>→ {c.to}</b>
                    </div>
                  ))}
                  {r.changes.length > 1 && <small className="wb-best-linked">ต้องเปลี่ยนพร้อมกัน (ย้ายของระหว่างชิ้น)</small>}
                </div>
                <span className="wb-best-gains">
                  {METRICS.map((m) => (
                    <span key={m} className={`${tone(r.gain[m])} ${sort === m ? "sorted" : ""}`}>
                      <small>{METRIC_LABEL[m]}</small>
                      {pct(r.gain[m])}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ol>
          <button
            className="wb-button primary wb-best-apply"
            disabled={!better}
            onClick={() => onApply(outcome.best, `Best Build ${METRIC_LABEL[outcome.metric]} ${pct(outcome.gain[outcome.metric])}`)}
          >
            ใช้ Best Build ในชุดทดลอง
          </button>
        </>
      )}
      <p className="wb-rank-note">
        <Info size={13} />
        ลอง {outcome.runs} ครั้ง · {outcome.passes} รอบ · {METRIC_LABEL.normal} = {METRIC_HINT.normal} · {METRIC_LABEL.withBeasts} ={" "}
        {METRIC_HINT.withBeasts}
      </p>
    </>
  );
}

/**
 * All-around (owner, 14 Dec 2026): every Lv.160 (top level) MVP/MINI of the preset's size, one
 * target per element + race + RED (the same three give the same damage), so one build is good
 * against all of them, not just the selected boss.
 */
export function allAroundTargets(catalog: Catalog, size?: string) {
  const pool = catalog.targets.filter((t) => !size || t.size === size);
  const top = Math.max(0, ...pool.map((t) => t.level ?? 0));
  const out = new Map<string, { id: string; names: string[] }>();
  for (const t of pool) {
    if ((t.level ?? 0) !== top) continue;
    const key = [t.element ?? "?", t.race ?? "?", t.red?.toFixed(3) ?? "?"].join("|");
    const name = t.name.replace(/ · .*$/, "");
    const g = out.get(key);
    if (g) g.names.push(name);
    else out.set(key, { id: t.id, names: [name] });
  }
  return { level: top, groups: [...out.values()], count: [...out.values()].reduce((n, g) => n + g.names.length, 0) };
}

/** RED groups among the page's targets; with a preset size, only targets of that size. */
export function redGroupsFor(catalog: Catalog, size?: string) {
  const out = new Map<string, { ids: string[]; names: string[] }>();
  for (const t of catalog.targets) {
    if (t.red == null || (size && t.size !== size)) continue;
    const red = t.red.toFixed(3);
    const g = out.get(red) ?? { ids: [], names: [] };
    g.ids.push(t.id);
    g.names.push(t.name.replace(/ · .*$/, ""));
    out.set(red, g);
  }
  return [...out.entries()].map(([red, g]) => ({ red, ...g })).sort((a, b) => +a.red - +b.red);
}
