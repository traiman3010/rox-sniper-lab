// "Normal attack, no buffs, 1 hit" (owner, 14 Dec 2026): a number to check against one hit on a
// boss in game. Same engine run as the rest of the page with every buff and in-combat effect off,
// no Focused marks, first hit. Plus DPS / DPM of the 60 s timeline (buffs and set effects averaged
// over the time they are up).
import React, { useMemo } from "react";
import { Target } from "lucide-react";
import type { BuildInput, Catalog, CompareResult, EngineModule } from "./types";

const OFF = {
  tender: false,
  flash: false,
  spear: false,
  nian: false,
  faceworm: false,
  vesper: false,
  mystic: false,
  alien: false,
  bossSet: "",
  bossSetEnhance: 0,
  cecil: false,
  seeThrough: false,
  eternalChaos: false,
  eternalChaosShadow: false,
} as const;

/** One normal arrow with nothing on: no skill buffs, no gear/card/Divinity procs, no party song, 0 marks. */
export function bareNormalHit(api: EngineModule, build: BuildInput, targetId: string, catalog: Catalog) {
  const bare: BuildInput = { ...build, buffs: [], combat: { ...build.combat, ...OFF } };
  const r = api.simulate(bare, { targetId }, { seconds: 1, stacks: "zero" }, catalog);
  return r.sources.find((s) => s.id === "normal")?.perHit ?? null;
}

const n = (v: number) => Math.round(v).toLocaleString("th-TH");
const pct = (a: number, b: number) => (a ? ((b - a) / a) * 100 : 0);
const signed = (p: number) => (Math.abs(p) < 0.005 ? "เท่าเดิม" : `${p > 0 ? "+" : ""}${p.toFixed(2)}%`);

export function SingleHit({
  api,
  base,
  trial,
  catalog,
  target,
  result,
}: {
  api: EngineModule;
  base: BuildInput;
  trial: BuildInput;
  catalog: Catalog;
  target: string;
  result: CompareResult | null;
}) {
  const hits = useMemo(() => {
    try {
      return { a: bareNormalHit(api, base, target, catalog), b: bareNormalHit(api, trial, target, catalog), error: "" };
    } catch (e) {
      return { a: null, b: null, error: String(e).replace(/^Error: /, "") };
    }
  }, [api, base, trial, catalog, target]);
  const name = catalog.targets.find((t) => t.id === target)?.name ?? target;
  const changed = JSON.stringify(base.gear) !== JSON.stringify(trial.gear) || JSON.stringify(base.divinity) !== JSON.stringify(trial.divinity);
  return (
    <section className="wb-card wb-single-hit" aria-label="ตีธรรมดา 1 ครั้ง ไม่มีบัฟ">
      <div className="wb-section-heading">
        <h2>
          <Target size={16} /> ตีธรรมดา 1 ครั้ง · ไม่มีบัฟ
        </h2>
        <span className="wb-approx">ไว้เทียบในเกม</span>
      </div>
      <p className="wb-single-caption">
        เป้า {name} · ปิดบัฟสกิล/Spooky/เพลงปาร์ตี้/เอฟเฟกต์การ์ด-เซต-Divinity ทั้งหมด · ยังไม่มี Focused mark (ดอกแรก)
      </p>
      {hits.error ? (
        <p className="wb-single-error">{hits.error}</p>
      ) : (
        <div className="wb-single-grid">
          <div>
            <small>ชุดฐาน</small>
            <strong>{hits.a == null ? "—" : n(hits.a)}</strong>
          </div>
          {changed && (
            <div>
              <small>ชุดทดลอง</small>
              <strong>{hits.b == null ? "—" : n(hits.b)}</strong>
              {hits.a != null && hits.b != null && <em>{signed(pct(hits.a, hits.b))}</em>}
            </div>
          )}
        </div>
      )}
      <p className="wb-single-note">
        ตัวเลขนี้คือดาเมจคริติคอลของลูกธนูปกติ (สูตรตีธรรมดา) · พาเนลมี Warg Rider ติดอยู่แล้วเหมือนในเกม · ในเกมให้ถอดบัฟ/ไม่มีเพลง แล้วดูเลขดอกแรกที่โดนบอส
      </p>
      {result && (
        <div className="wb-single-dps">
          <h3>ดาเมจต่อเวลา (60 วิ · บัฟและเอฟเฟกต์ที่เลือกคิดเฉลี่ยตามเวลาที่ติด)</h3>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>DPS (ต่อวิ)</th>
                <th>DPM (ต่อนาที)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>ชุดฐาน</td>
                <td>{n(result.a.dps)}</td>
                <td>{n(result.a.dps * 60)}</td>
              </tr>
              <tr>
                <td>ชุดทดลอง</td>
                <td>{n(result.b.dps)}</td>
                <td>
                  {n(result.b.dps * 60)} <em>{signed(pct(result.a.dps, result.b.dps))}</em>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
