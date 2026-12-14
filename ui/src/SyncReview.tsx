import React, { useEffect, useRef, useState } from "react";
import { Check, Info, RefreshCw } from "lucide-react";
import type { BuildInput, Catalog, PresetId, PresetSnapshot } from "./types";
import { convertPreset, PRESETS } from "./presets";
import type { EnchantEntry, RawPreset } from "./presets";

export type OwnedRefresh =
  | { ok: true; divinity: number; bagCards: number; enchants: number; captured: string }
  | { ok: false; error: string };

async function request(url: string, body?: unknown, signal?: AbortSignal) {
  const r = await fetch(url, {
    cache: "no-store",
    signal,
    ...(body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!r.ok) throw Error(`ติดต่อส่วนอ่านข้อมูลไม่สำเร็จ (${r.status})`);
  try {
    return await r.json();
  } catch {
    throw Error(
      "ส่วนอ่านข้อมูลไม่ได้ตอบกลับเป็น JSON · เปิดตัวช่วยแล้วลองใหม่",
    );
  }
}
export function validateStaged(
  profile: { characterUid?: string | number; presets?: RawPreset[] },
  id: PresetId,
  c: Catalog,
) {
  const raw = profile.presets?.find((p) => p.size === id);
  if (
    !c.characterUid ||
    String(profile.characterUid) !== String(c.characterUid) ||
    !raw ||
    String(raw.characterUid) !== String(c.characterUid)
  )
    throw Error("ตัวละครที่อ่านไม่ตรงกับฐานนี้ จึงยังไม่แทนข้อมูล");
  if (
    raw.name !== PRESETS.find((p) => p.id === id)?.name ||
    raw.temporaryBuffsAbsentDeclaredByUser !== true
  )
    throw Error("ชื่อชุดหรือคำยืนยันไม่มีบัฟยังไม่ตรง จึงยังไม่แทนข้อมูล");
  return raw;
}
/** Cards taken off / put on per gear piece between two builds (same card twice counts twice). */
export function cardChanges(before: BuildInput, after: BuildInput, c: Catalog) {
  const name = (id: number) => c.cards.find((k) => k.id === id)?.name ?? String(id);
  const out: { slot: string; item: string; removed: string[]; added: string[] }[] = [];
  for (const g of after.gear) {
    const old = before.gear.find((p) => p.slot === g.slot);
    const count = (ids: number[]) => ids.filter(Boolean).reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map<number, number>());
    const a = count((old?.cards ?? []).map((x) => x.id)),
      b = count(g.cards.map((x) => x.id));
    const diff = (x: Map<number, number>, y: Map<number, number>) =>
      [...x].flatMap(([id, n]) => Array(Math.max(0, n - (y.get(id) ?? 0))).fill(name(id)));
    const removed = diff(a, b),
      added = diff(b, a);
    if (removed.length || added.length)
      out.push({ slot: g.slot, item: c.items.find((i) => i.id === g.itemId)?.name ?? g.slot, removed, added });
  }
  return out;
}
export function SyncReview({
  presetId,
  catalog,
  onAdopt,
}: {
  presetId: PresetId;
  catalog: Catalog;
  /** `owned`: result of refreshing the owned-items files from this read (null if it failed). */
  onAdopt: (s: PresetSnapshot, owned: OwnedRefresh | null) => void;
}) {
  const [stamp, setStamp] = useState(""),
    [adopting, setAdopting] = useState(false);
  async function adopt(snapshot: PresetSnapshot) {
    if (adopting) return;
    setAdopting(true);
    let owned: OwnedRefresh | null = null;
    try {
      const r = await request("/api/sync/owned", { stamp, size: presetId });
      owned = r.ok ? (r as OwnedRefresh) : { ok: false, error: String(r.error ?? "ไม่ทราบสาเหตุ") };
    } catch (e) {
      owned = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    if (alive.current) setAdopting(false);
    onAdopt(snapshot, owned);
  }
  const [phase, setPhase] = useState("checking"),
    [message, setMessage] = useState(""),
    [games, setGames] = useState(0),
    [confirmed, setConfirmed] = useState(false),
    [review, setReview] = useState<PresetSnapshot | null>(null);
  const busy = useRef(false),
    alive = useRef(true);
  async function check() {
    setPhase("checking");
    setMessage("");
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 5000);
    try {
      // Static artifact build: no local helper or /api exists, show "unavailable".
      if (import.meta.env.VITE_STATIC_ARTIFACT === "1")
        throw Error("static artifact build");
      const s = await request("/api/sync/status", undefined, controller.signal);
      if (!s.helper) throw Error(s.error || "ยังไม่ได้เปิดตัวช่วย");
      if (alive.current) {
        setGames(s.gameInstances ?? 0);
        setPhase("ready");
      }
    } catch {
      if (alive.current) {
        setPhase("unavailable");
        setMessage(
          import.meta.env.VITE_STATIC_ARTIFACT === "1"
            ? "หน้านี้เป็นเวอร์ชันออนไลน์ ซิงก์จากเกมได้เฉพาะตอนเปิด sniper-lab\\ui\\start-preview.cmd ในเครื่อง"
            : "ยังเชื่อมต่อตัวช่วยไม่ได้ ปิดแล้วเปิด sniper-lab\\ui\\start-preview.cmd ใหม่ (จะเปิดหน้าต่าง “ROX sync helper” ให้เอง) แล้วกดตรวจอีกครั้ง",
        );
      }
    } finally {
      clearTimeout(timer);
    }
  }
  useEffect(() => {
    alive.current = true;
    if (presetId === "PvP") setPhase("pvp");
    else void check();
    return () => {
      alive.current = false;
    };
  }, []);
  async function read() {
    if (busy.current || !confirmed || !games || presetId === "PvP") return;
    busy.current = true;
    setPhase("reading");
    setMessage("");
    try {
      const response = await request("/api/sync/read", {
        size: presetId,
        confirmNoTemporaryBuffs: true,
      });
      if (!response.ok || !/^\d{8}T\d{12}Z$/.test(String(response.stamp)))
        throw Error(response.error || "ข้อมูลรอบอ่านไม่ถูกต้อง");
      const [profile, enchants] = await Promise.all([
        request(`/api/sync/staged/${response.stamp}`),
        request(`${import.meta.env.BASE_URL}data/workbench-enchants.json`),
      ]);
      const raw = validateStaged(profile, presetId, catalog);
      const next = convertPreset(
        raw,
        catalog,
        enchants.entries as EnchantEntry[],
      );
      if (alive.current) {
        setStamp(String(response.stamp));
        setReview(next);
        setPhase("review");
      }
    } catch (e) {
      if (alive.current) {
        setMessage(e instanceof Error ? e.message : String(e));
        setPhase("error");
      }
    } finally {
      busy.current = false;
    }
  }
  const changes =
    review?.baseline.panel.filter(
      (s) =>
        s.value !==
        catalog.baseline.panel.find((p) => p.name === s.name)?.value,
    ) ?? [];
  const gearChanges =
    review?.baseline.build.gear.filter(
      (g) =>
        JSON.stringify(g) !==
        JSON.stringify(
          catalog.baseline.build.gear.find((p) => p.slot === g.slot),
        ),
    ).length ?? 0;
  const cards = review ? cardChanges(catalog.baseline.build, review.baseline.build, catalog) : [];
  return (
    <div className="wb-sync-content">
      <div className="wb-sync-preset">
        <RefreshCw size={21} />
        <div>
          <b>{PRESETS.find((p) => p.id === presetId)?.name}</b>
          <small>อ่าน → ตรวจความต่าง → ใช้เป็นฐานในเว็บนี้</small>
        </div>
      </div>
      {phase === "checking" && <p role="status">กำลังตรวจตัวช่วยในเครื่อง…</p>}
      {phase === "pvp" && (
        <p className="wb-inline-notice">
          <Info size={17} />
          ตัวอ่านปัจจุบันรองรับ Large / Med / Small เท่านั้น ยังซิงก์ PvP ไม่ได้
        </p>
      )}
      {phase === "unavailable" && (
        <>
          <p className="wb-inline-notice">
            <Info size={17} />
            {message}
          </p>
          <button className="wb-button quiet" onClick={() => void check()}>
            ตรวจอีกครั้ง
          </button>
        </>
      )}
      {(phase === "ready" || phase === "error") && (
        <>
          <p className="wb-inline-notice">
            <Info size={17} />
            {games
              ? `พบเกม ${games} หน้าต่าง · เลือกเฉพาะตัวละครที่ตรงกับฐานนี้`
              : "ยังไม่พบเกมที่เปิดอยู่ · ใช้ฐานเดิมจัดชุดต่อได้"}
          </p>
          <ol>
            <li>เลือก {PRESETS.find((p) => p.id === presetId)?.name} ในเกม</li>
            <li>
              หยุดโจมตี รอบัฟชั่วคราวหมด คงสถานะ Warg/สัตว์เลี้ยงเหมือนฐานเดิม
            </li>
            <li>กดอ่านและคงชุดเดิมไว้ระหว่างอ่าน</li>
          </ol>
          <label className="wb-sync-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>เลือกชุดนี้ในเกมแล้ว หยุดโจมตี และไม่มีบัฟชั่วคราว</span>
          </label>
          {phase === "error" && (
            <p role="alert" className="wb-sync-error">
              {message}
            </p>
          )}
          <div className="wb-modal-actions">
            <button className="wb-button quiet" onClick={() => void check()}>
              ตรวจอีกครั้ง
            </button>
            <button
              className="wb-button primary"
              disabled={!games || !confirmed}
              onClick={() => void read()}
            >
              <RefreshCw size={16} />
              อ่านจากเกม
            </button>
          </div>
        </>
      )}
      {phase === "reading" && (
        <p className="wb-inline-notice" role="status">
          <RefreshCw size={18} />
          กำลังอ่าน ใช้เวลาประมาณ 1–2 นาที กรุณาอย่าสลับชุดระหว่างนี้
        </p>
      )}
      {phase === "review" && review && (
        <>
          <p className="wb-inline-notice">
            <Check size={17} />
            อ่านสำเร็จ ยังไม่ได้แทนฐาน · สเตทเปลี่ยน {changes.length} ค่า /
            อุปกรณ์เปลี่ยน {gearChanges} ช่อง / การ์ดเปลี่ยน {cards.length} ชิ้น
          </p>
          {cards.length > 0 && (
            <ul className="wb-sync-cards">
              {cards.map((x) => (
                <li key={x.slot}>
                  <b>{x.item}</b>
                  {x.removed.length > 0 && <span className="out">ถอด {x.removed.join(", ")}</span>}
                  {x.added.length > 0 && <span className="in">ใส่ {x.added.join(", ")}</span>}
                </li>
              ))}
            </ul>
          )}
          <div className="wb-sync-diff">
            <table>
              <thead>
                <tr>
                  <th>สเตท</th>
                  <th>ฐานเดิม</th>
                  <th>ที่อ่านใหม่</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((s) => (
                  <tr key={s.id}>
                    <th>{s.name}</th>
                    <td>
                      {catalog.baseline.panel
                        .find((p) => p.name === s.name)
                        ?.value.toLocaleString() ?? "—"}
                      {s.percentage &&
                      catalog.baseline.panel.some((p) => p.name === s.name)
                        ? "%"
                        : ""}
                    </td>
                    <td>
                      {s.value.toLocaleString()}
                      {s.percentage ? "%" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            การใช้ฐานใหม่จะเริ่มชุดทดลองใหม่สำหรับพรีเซตนี้
            ชุดทดลองและฐานก่อนหน้าจะเก็บในประวัติของเบราว์เซอร์นี้
          </p>
          <div className="wb-modal-actions">
            <button
              className="wb-button quiet"
              onClick={() => {
                setReview(null);
                setPhase("ready");
                setConfirmed(false);
              }}
            >
              ยังไม่ใช้
            </button>
            <button
              className="wb-button primary"
              disabled={adopting}
              onClick={() => void adopt(review)}
            >
              {adopting ? "กำลังอัปเดตรายการของที่มี…" : "ใช้เป็นฐานในเว็บนี้"}
            </button>
          </div>
        </>
      )}
      <p className="wb-sync-footnote">
        อ่านจากเกมอย่างเดียว · กดใช้แล้วจะอัปเดตฐานพรีเซตนี้
        และรายการของที่มี (Divinity / การ์ด / Enchant) ให้ Best Build
      </p>
    </div>
  );
}
