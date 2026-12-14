import React, { useEffect, useMemo, useRef, useState } from "react";
import { byCityOrder } from "./enchant-ranking";
import { createRoot } from "react-dom/client";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Crosshair,
  Download,
  Info,
  Layers,
  Lightbulb,
  Lock,
  Package,
  RotateCcw,
  RefreshCw,
  Star,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trophy,
  X,
  Crown,
} from "lucide-react";
import { Moon, Sun } from "lucide-react";
import type {
  BuildInput,
  Card,
  Catalog,
  CompareResult,
  EnchantPick,
  EngineModule,
  GearPick,
  Item,
  ResolvedStats,
  Verified,
  PresetId,
  PresetSnapshot,
  SavedBuild,
} from "./types";
import "./theme-colors.css";
import "./style.css";
import "./workbench.css";
import "./features.css";
import "./theme-dark.css";
import {
  ATTACK_RATE_DEFAULT,
  ATTACK_RATE_MAX,
  engineBridge,
  reloadOwned,
} from "./engine-bridge";
import {
  PRESETS,
  catalogForPreset,
  defaultTarget,
  draftPvP,
  normalizeSaved,
  migrateSpookySession,
  OWNER_SPOOKY_STARS,
  spiritStars,
  withSpirit,
} from "./presets";
import { SpookyLamp } from "./SpookyLamp";
import { CombatEffects } from "./CombatEffects";
import { CardSetPanel, shortSetName } from "./CardSetPanel";
import { setChanges } from "./card-sets";
import { SingleHit } from "./SingleHit";
import { SyncReview, type OwnedRefresh } from "./SyncReview";
import { EnchantRanking } from "./EnchantRanking";
import { DivinityRanking } from "./DivinityRanking";
import { Suggestions } from "./Suggestions";
import { BestBuild } from "./BestBuild";
import { PieceEnchantLibrary } from "./OwnedEnchant";
import type { RowChoice } from "./enchant-ranking";
import { DivinityEditor } from "./DivinityEditor";
import {
  PART_NAMES,
  sameDivinity,
  typeOf,
  withBaseDivinity,
  withCapturedDivinity,
} from "./divinity";
type Draft = { build: BuildInput; snapshot: PresetSnapshot; target: string };
const SESSION_STORAGE = "windhawk-equipment-workspace.v2";

const SLOTS = [
  { id: "weapon", name: "อาวุธ", kind: "weapon" },
  { id: "offhand", name: "มือรอง", kind: "offhand" },
  { id: "armor", name: "เกราะ", kind: "armor" },
  { id: "cloak", name: "ผ้าคลุม", kind: "cloak" },
  { id: "shoes", name: "รองเท้า", kind: "shoes" },
  { id: "talisman", name: "Talisman", kind: "talisman" },
  { id: "acc1", name: "เครื่องประดับ 1", kind: "acc" },
  { id: "acc2", name: "เครื่องประดับ 2", kind: "acc" },
  { id: "head", name: "ศีรษะ", kind: "head" },
  { id: "face", name: "ใบหน้า", kind: "face" },
  { id: "mouth", name: "ปาก", kind: "mouth" },
  { id: "outfit", name: "ชุดคอสตูม", kind: "costume" },
  { id: "back", name: "หลัง", kind: "costume" },
];
const QUALITY: Record<number, string> = {
  1: "ทั่วไป",
  2: "หายาก",
  3: "ระดับสูง",
  4: "ตำนาน",
  5: "ตำนาน",
};
const VERIFIED: Record<Verified, string> = {
  exact: "ตรงกับเกม",
  approx: "ค่าประมาณ",
  unverified: "ยังไม่ยืนยันในเกม",
};
const STORAGE = "windhawk-equipment-preview.v1";
const clone = <T,>(v: T): T => structuredClone(v);
const roman = (n: number) =>
  [
    "—",
    "I",
    "II",
    "III",
    "IV",
    "V",
    "VI",
    "VII",
    "VIII",
    "IX",
    "X",
    "XI",
    "XII",
  ][n] ?? String(n);
const number = (v: number, digits = 0) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(v);
const signed = (v: number) => `${v > 0 ? "+" : ""}${number(v, 2)}%`;
const tag = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").trim();
function useDebounced<T>(value: T, delay = 120) {
  const [v, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}
function VerifiedBadge({ value = "unverified" }: { value?: Verified }) {
  return (
    <span className={`verified ${value}`}>
      <span />
      {VERIFIED[value]}
    </span>
  );
}
function Sprite({
  icon,
  size = 48,
  kind = "item",
}: {
  icon?: number[];
  size?: number;
  kind?: string;
}) {
  return icon ? (
    <span
      className="sprite"
      aria-hidden
      style={{
        width: size,
        height: size,
        backgroundImage: `url('${import.meta.env.BASE_URL}icons/sheet_${String(icon[0]).padStart(2, "0")}.webp')`,
        backgroundSize: `${32 * size}px auto`,
        backgroundPosition: `-${icon[1] * size}px -${icon[2] * size}px`,
      }}
    />
  ) : (
    <span className="sprite empty-icon" style={{ width: size, height: size }}>
      {kind === "card" ? (
        <Layers size={size * 0.55} />
      ) : (
        <Crosshair size={size * 0.55} />
      )}
    </span>
  );
}
function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
  variant = "",
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  variant?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    const returnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    d?.showModal();
    return () => {
      if (d?.open) d.close();
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={`modal ${wide ? "wide" : ""} ${variant}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal-top">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          className="icon-button"
          aria-label="ปิดหน้าต่าง"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function PropertyList({ item }: { item: Item }) {
  return (
    <div className="property-chips">
      {item.base.map((p) => (
        <span key={p.id}>
          {p.name}{" "}
          <b>
            {p.value > 0 ? "+" : ""}
            {number(p.value, 2)}
            {p.percentage ? "%" : ""}
          </b>
        </span>
      ))}
      {!item.base.length && <span>ไม่มีสเตทพื้นฐานในรายการนี้</span>}
    </div>
  );
}
// Dark mode: index.html applies the saved choice before first paint (default dark).
const THEME_STORAGE = "sniper-lab-theme";
function useTheme() {
  const [theme, setTheme] = useState<"dark" | "light">(() =>
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );
  useEffect(() => {
    // Many controls use `transition: all`; switch colors at once instead of fading.
    const root = document.documentElement;
    root.classList.add("theme-switching");
    root.dataset.theme = theme;
    void root.offsetWidth;
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#0f1520" : "#e9eef5");
    try {
      localStorage.setItem(THEME_STORAGE, theme);
    } catch {}
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))] as const;
}

function App() {
  const [theme, toggleTheme] = useTheme();
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [api, setApi] = useState<EngineModule | null>(null),
    [error, setError] = useState("");
  const [base, setBase] = useState<BuildInput | null>(null),
    [trial, setTrial] = useState<BuildInput | null>(null),
    [activeSlot, setActiveSlot] = useState("weapon");
  const [modal, setModal] = useState<
      | "picker"
      | "card"
      | "saved"
      | "save"
      | "buffs"
      | "limits"
      | "panel"
      | "sets"
      | "source"
      | "sync"
      | "spirit"
      | "rank"
      | "divrank"
      | "suggest"
      | "best"
      | null
    >(null),
    [cardPosition, setCardPosition] = useState(0),
    [tab, setTab] = useState("equipment");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorSection, setEditorSection] = useState("enchant");
  const [divinityOpen, setDivinityOpen] = useState(false);
  const [divRankScope, setDivRankScope] = useState<number | "all">("all");
  const [target, setTarget] = useState("Phreeoni:160"),
    [saved, setSaved] = useState<SavedBuild[]>([]),
    [saveName, setSaveName] = useState("ชุดทดลอง 1"),
    [toast, setToast] = useState("");
  const [presetId, setPresetId] = useState<PresetId>("Large");
  const [drafts, setDrafts] = useState<Partial<Record<PresetId, Draft>>>({});
  const [history, setHistory] = useState<
    { presetId: PresetId; draft: Draft; archived: string }[]
  >([]);
  const [sessionReady, setSessionReady] = useState(false);
  const [result, setResult] = useState<CompareResult | null>(null),
    [stats, setStats] = useState<ResolvedStats | null>(null),
    [engineMessage, setEngineMessage] = useState(""),
    [detailSource, setDetailSource] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const m = engineBridge;
        const c = await m.loadCatalog();
        if (!Array.isArray(c.items) || !c.baseline?.build)
          throw Error("รูปแบบแค็ตตาล็อกยังไม่ตรงกับหน้าตัวอย่าง");
        let id: PresetId = "Large",
          restored: Partial<Record<PresetId, Draft>> = {};
        try {
          const session = migrateSpookySession(
            JSON.parse(localStorage.getItem(SESSION_STORAGE) || "null"),
          );
          if (
            session?.characterUid === c.characterUid &&
            session.version === 2
          ) {
            if (Array.isArray(session.snapshots))
              c.presets = session.snapshots.map((p: PresetSnapshot) =>
                withCapturedDivinity(c.divinity, p),
              );
            if (PRESETS.some((p) => p.id === session.selected))
              id = session.selected;
            restored = session.drafts ?? {};
            setDrafts(restored);
            if (Array.isArray(session.history)) setHistory(session.history);
          }
        } catch {}
        const restoredSnapshot = restored[id]?.snapshot;
        const snapshot =
          (restoredSnapshot && withCapturedDivinity(c.divinity, restoredSnapshot)) ??
          c.presets?.find((p) => p.id === id) ??
          (id === "PvP"
            ? draftPvP(c.baseline.level)
            : {
                id: "Large" as const,
                baseline: c.baseline,
                projection: c.projection,
                notes: [],
              });
        setCatalog(catalogForPreset(c, snapshot));
        setApi(m);
        setPresetId(id);
        setBase(withSpirit(snapshot.baseline.build));
        setTrial(
          withBaseDivinity(
            withSpirit(restored[id]?.build ?? snapshot.baseline.build),
            snapshot.baseline.build,
          ),
        );
        setTarget(restored[id]?.target ?? defaultTarget(c, id));
        try {
          const stored = JSON.parse(localStorage.getItem(STORAGE) || "{}");
          if (Array.isArray(stored.saved))
            setSaved(normalizeSaved(stored.saved));
        } catch {}
        setSessionReady(true);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, []);
  useEffect(() => {
    if (!sessionReady || !catalog || !trial || !base) return;
    const snapshot: PresetSnapshot = {
      id: presetId,
      baseline: { ...catalog.baseline, build: base },
      projection: catalog.projection,
      notes: [],
    };
    try {
      localStorage.setItem(
        SESSION_STORAGE,
        JSON.stringify({
          version: 2,
          spookyStars: OWNER_SPOOKY_STARS,
          characterUid: catalog.characterUid,
          selected: presetId,
          snapshots: catalog.presets,
          drafts: { ...drafts, [presetId]: { build: trial, snapshot, target } },
          history,
        }),
      );
    } catch {
      setToast(
        "บันทึกชุดร่างอัตโนมัติไม่สำเร็จ พื้นที่เบราว์เซอร์อาจเต็ม · ส่งออกไฟล์เพื่อเก็บชุดไว้ได้",
      );
    }
  }, [sessionReady, catalog, trial, base, presetId, drafts, target, history]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!catalog || !base || !trial || !api) return;
    if (presetId === "PvP") {
      setResult(null);
      setStats(null);
      setEngineMessage(
        "PvP: จัดชุดร่างได้ ยังไม่มีฐานตัวละครหรือสูตร PvP ที่เชื่อมกับหน้านี้",
      );
      return;
    }
    if (api.engineReady === false) {
      setEngineMessage("ส่วนคำนวณยังไม่พร้อมเชื่อมต่อ");
      setResult(null);
      setStats(null);
      return;
    }
    const t = setTimeout(() => {
      try {
        setStats(api.resolveStats(trial, catalog));
        setResult(
          api.compare(
            base,
            trial,
            { targetId: target },
            { seconds: 60, stacks: "timeline" },
            catalog,
          ),
        );
        setEngineMessage("");
      } catch (e) {
        setResult(null);
        setStats(null);
        setEngineMessage(String(e).replace(/^Error: /, ""));
      }
    }, 120);
    return () => clearTimeout(t);
  }, [catalog, base, trial, api, target, presetId]);
  // DPM change for each Spooky star vs the current star, with the spirit skill on for both.
  const spookyStarDiffs = useMemo(() => {
    if (modal !== "spirit" || !catalog || !base || !trial || !api || presetId === "PvP")
      return null;
    try {
      const on = (b: BuildInput): BuildInput => ({
        ...b,
        buffs: b.buffs.includes("spooky") ? b.buffs : [...b.buffs, "spooky"],
      });
      const star = (n: 1 | 2 | 3 | 4 | 5) =>
        on({ ...trial, spirit: { id: "spooky-lamp", stars: n } });
      const ref = star(spiritStars(base) as 1 | 2 | 3 | 4 | 5);
      const out: Record<number, number> = {};
      for (const n of [1, 2, 3, 4, 5] as const)
        out[n] = api.compare(
          ref,
          star(n),
          { targetId: target },
          { seconds: 60, stacks: "timeline" },
          catalog,
        ).totalChangePct;
      return out;
    } catch {
      return null;
    }
  }, [modal, catalog, base, trial, api, target, presetId]);
  const items = useMemo(
    () => new Map(catalog?.items.map((i) => [i.id, i]) ?? []),
    [catalog],
  );
  const cards = useMemo(
    () => new Map(catalog?.cards.map((i) => [i.id, i]) ?? []),
    [catalog],
  );
  const changes = useMemo(
    () =>
      !trial || !base
        ? []
        : trial.gear.filter(
            (g) =>
              JSON.stringify(g) !==
              JSON.stringify(base.gear.find((b) => b.slot === g.slot)),
          ),
    [trial, base],
  );
  const pick = trial?.gear.find((g) => g.slot === activeSlot),
    item = pick ? items.get(pick.itemId) : undefined;
  const basePick = base?.gear.find((g) => g.slot === activeSlot),
    baseItem = basePick ? items.get(basePick.itemId) : undefined;
  const updatePick = (value: Partial<GearPick>) =>
    setTrial((previous) =>
      previous
        ? {
            ...previous,
            gear: previous.gear.map((g) =>
              g.slot === activeSlot ? { ...g, ...value } : g,
            ),
          }
        : previous,
    );
  const notify = (message: string) => setToast(message);
  function switchPreset(id: PresetId, savedBuild?: SavedBuild) {
    if (!catalog || !trial || !base) return;
    const current: Draft = {
      build: clone(trial),
      snapshot: {
        id: presetId,
        baseline: { ...catalog.baseline, build: clone(base) },
        projection: catalog.projection,
        notes: [],
      },
      target,
    };
    setDrafts((d) => ({ ...d, [presetId]: current }));
    const previous = drafts[id];
    const snapshot = withCapturedDivinity(
      catalog.divinity,
      savedBuild?.baseline ??
        (savedBuild ? undefined : previous?.snapshot) ??
        catalog.presets?.find((p) => p.id === id) ??
        draftPvP(catalog.baseline.level),
    );
    const next =
      savedBuild?.build ?? previous?.build ?? snapshot.baseline.build;
    setCatalog(catalogForPreset(catalog, snapshot));
    setPresetId(id);
    setBase(withSpirit(snapshot.baseline.build));
    setTrial(withBaseDivinity(withSpirit(next), snapshot.baseline.build));
    setTarget(
      savedBuild?.targetId ?? previous?.target ?? defaultTarget(catalog, id),
    );
    setResult(null);
    setStats(null);
    setEditorOpen(false);
    setDivinityOpen(false);
  }
  function adoptSnapshot(snapshot: PresetSnapshot, owned: OwnedRefresh | null = null) {
    if (!catalog || !trial || !base) return;
    const archive = {
      presetId,
      draft: {
        build: clone(trial),
        snapshot: {
          id: presetId,
          baseline: { ...catalog.baseline, build: clone(base) },
          projection: catalog.projection,
          notes: [],
        },
        target,
      },
      archived: new Date().toISOString(),
    };
    const nextHistory = [...history, archive],
      snapshots = [
        ...(catalog.presets ?? []).filter((p) => p.id !== presetId),
        snapshot,
      ];
    const nextTrial = withSpirit(snapshot.baseline.build),
      nextDrafts = {
        ...drafts,
        [presetId]: { build: nextTrial, snapshot, target },
      };
    try {
      localStorage.setItem(
        SESSION_STORAGE,
        JSON.stringify({
          version: 2,
          spookyStars: OWNER_SPOOKY_STARS,
          characterUid: catalog.characterUid,
          selected: presetId,
          snapshots,
          drafts: nextDrafts,
          history: nextHistory,
        }),
      );
    } catch {
      notify("พื้นที่เบราว์เซอร์ไม่พอ เก็บฐานเดิมไว้ก่อนและส่งออกชุดทดลองได้");
      return;
    }
    setHistory(nextHistory);
    setDrafts(nextDrafts);
    setCatalog(catalogForPreset({ ...catalog, presets: snapshots }, snapshot));
    setBase(clone(nextTrial));
    setTrial(clone(nextTrial));
    setResult(null);
    setStats(null);
    setModal(null);
    if (!owned?.ok) {
      notify(
        `ใช้ฐานใหม่ในเว็บนี้แล้ว · แต่อัปเดตรายการของที่มีไม่สำเร็จ${owned ? ` (${owned.error})` : ""} · Best Build ยังใช้รายการเดิม`,
      );
      return;
    }
    const counts = `Divinity ${owned.divinity} ชิ้น · การ์ดในกระเป๋า ${owned.bagCards} แบบ · Enchant ${owned.enchants} ชุด`;
    reloadOwned(catalog)
      .then((patch) => {
        setCatalog((c) => (c ? { ...c, ...patch } : c));
        notify(`ใช้ฐานใหม่แล้ว · อัปเดตรายการของที่มี: ${counts}`);
      })
      .catch((e) =>
        notify(`ใช้ฐานใหม่แล้ว · ไฟล์ของที่มีอัปเดตแล้วแต่โหลดใหม่ไม่สำเร็จ (${e instanceof Error ? e.message : e}) · รีเฟรชหน้าเว็บ`),
      );
  }
  function writeSaved(next: SavedBuild[]) {
    const old = JSON.parse(localStorage.getItem(STORAGE) || "{}");
    localStorage.setItem(STORAGE, JSON.stringify({ ...old, saved: next }));
    setSaved(next);
  }
  function choose(item: Item) {
    if (!trial) return;
    const old = trial.gear.find((g) => g.slot === activeSlot);
    const valid =
      old?.enchants.filter(
        (e) =>
          catalog?.libraries.find((l) => l.id === e.libraryId)?.group ===
          item.enchantGroup,
      ) ?? [];
    const compatible =
      old?.cards.filter((c) => {
        const def = cards.get(c.id);
        return !c.id || def?.slots.some((s) => item.cardSlots.includes(s));
      }) ?? [];
    const newPick: GearPick = {
      slot: activeSlot,
      itemId: item.id,
      refine: item.refineId ? (old?.refine ?? 0) : 0,
      upgrade: item.upgradeId ? (old?.upgrade ?? 0) : 0,
      extraHoles: old?.extraHoles ?? 0,
      cards: compatible.slice(0, item.maxHoles + (old?.extraHoles ?? 0)),
      enchants: valid,
    };
    setTrial({
      ...trial,
      gear: old
        ? trial.gear.map((g) => (g.slot === activeSlot ? newPick : g))
        : [...trial.gear, newPick],
    });
    setModal(null);
    notify(
      `เลือก ${item.name} แล้ว${old?.enchants.length && valid.length < old.enchants.length ? " · เลือก Enchant ใหม่ให้ตรงกลุ่มอุปกรณ์" : ""}`,
    );
  }
  function save() {
    if (!trial) return;
    const name = saveName.trim() || `ชุดทดลอง ${saved.length + 1}`;
    const next = [
      ...saved.filter(
        (s) => s.name !== name || (s.presetId ?? "Large") !== presetId,
      ),
      {
        name,
        build: clone(trial),
        presetId,
        targetId: target,
        baseline: {
          id: presetId,
          baseline: { ...catalog!.baseline, build: clone(base!) },
          projection: catalog!.projection,
          notes: [],
        },
      },
    ];
    try {
      writeSaved(next);
    } catch {
      notify("บันทึกไม่สำเร็จ · ลองส่งออกไฟล์ชุดทดลอง");
      return;
    }
    notify(`บันทึก “${name}” ในเครื่องแล้ว`);
  }
  function exportTrial() {
    if (!trial) return;
    const payload = {
      format: "windhawk-ui-draft-v1",
      name: saveName,
      build: trial,
      baselineName: catalog?.baseline.name,
      presetId,
      baselineCaptured: catalog?.baseline.captured,
      baselineSnapshot: {
        id: presetId,
        baseline: { ...catalog!.baseline, build: base },
        projection: catalog?.projection,
      },
      pendingBuffEffects: catalog?.buffs
        .filter((b) => b.supported === false && trial.buffs.includes(b.id))
        .map((b) => b.id),
      spiritEffectsCalculated: trial.buffs.includes("spooky") ? "approx" : false,
      attackRate: trial.attackRate ?? ATTACK_RATE_DEFAULT,
      targetId: target,
      seconds: 60,
      stacks: "timeline",
      engineContract: "claude/ENGINE-CONTRACT.md",
      calculationStatus: result ? "engine-result-available" : "not-calculated",
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "windhawk-trial-build.json";
    a.click();
    URL.revokeObjectURL(url);
    notify("ส่งออกชุดทดลองแล้ว");
  }
  if (error)
    return (
      <main className="load-screen">
        <Crosshair />
        <h1>เปิดห้องลองอุปกรณ์ไม่สำเร็จ</h1>
        <p>{error}</p>
        <button onClick={() => location.reload()}>ลองอีกครั้ง</button>
      </main>
    );
  if (!catalog || !trial || !base)
    return (
      <main className="load-screen">
        <div className="loading-ring" />
        <h1>กำลังจัดโต๊ะอุปกรณ์…</h1>
        <p>เตรียมไอเท็มสำหรับ Wind Hawk</p>
      </main>
    );
  const divinityChanges = (trial.divinity ?? []).filter(
    (p) =>
      !sameDivinity(
        [p],
        base.divinity?.filter((b) => b.part === p.part),
      ),
  ).length;
  const changeCount = changes.length + divinityChanges;
  const starChanged = spiritStars(trial) !== spiritStars(base);
  const selectedPending = catalog.buffs.filter(
    (b) =>
      b.supported === false &&
      (trial.buffs.includes(b.id) || (b.id === "spooky" && starChanged)),
  );
  const capturedDate = catalog.baseline.captured
    ? new Date(catalog.baseline.captured).toLocaleDateString("th-TH", {
        day: "numeric",
        month: "short",
      })
    : "ยังไม่มีฐานจากเกม";
  const sourceChange = (id: string) =>
    result?.perHitChange.find((r) => r.id === id);
  const mainIds = [
    "normal",
    "bird:falconry",
    trial.buffs.includes("precision")
      ? "precision"
      : (result?.b.sources.find((r) => r.id.startsWith("shadow:"))?.id ??
        "owl"),
  ];
  const mainLabels = [
    "โจมตีธรรมดา",
    "Falconry Mastery",
    trial.buffs.includes("precision") ? "Precision Shot" : "สกิลเสริมจากเงา",
  ];
  const statKeys = [
    "P.ATK",
    "DEX",
    "INT",
    "Crit DMG Bonus",
    "P.DMG Bonus",
    "Final P.DMG Bonus",
    "Neutral Enhance",
    "Bonus DMG to Large",
    "Bonus DMG to Medium",
    "Bonus DMG to Small",
  ];
  const statChanges = statKeys.filter(
    (key) =>
      stats &&
      Math.abs((stats.panel[key] ?? 0) - (base.baseStats?.[key] ?? 0)) > 0.005,
  );
  const modelWarnings = [
    ...new Set([...(stats?.unsupported ?? []), ...(result?.b.warnings ?? [])]),
  ];
  const openSlot = (slot: string) => {
    setActiveSlot(slot);
    const g = trial.gear.find((x) => x.slot === slot),
      def = g && items.get(g.itemId);
    setEditorSection(
      def?.enchantGroup ? "enchant" : def?.maxHoles ? "cards" : "investment",
    );
    setEditorOpen(true);
    if (!g) setModal("picker");
  };
  return (
    <div className="workbench-v2">
      <header className="wb-header">
        <a className="wb-brand" href="#">
          <span>
            <Crosshair size={23} />
          </span>
          <b>
            ROX <em>SNIPER LAB</em>
          </b>
        </a>
        <span className="wb-job">
          <span /> Wind Hawk
        </span>
        <div className="wb-header-actions">
          <button
            className="wb-button quiet wb-theme-toggle"
            onClick={toggleTheme}
            title={theme === "dark" ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด"}
            aria-label={theme === "dark" ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด"}
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button className="wb-button quiet" onClick={() => setModal("saved")}>
            <Layers size={16} />
            ชุดที่บันทึก{saved.length > 0 && <i>{saved.length}</i>}
          </button>
          <button
            className="wb-button primary"
            onClick={() => setModal("save")}
          >
            <Save size={16} />
            บันทึกชุด<span className="desktop-label">ทดลอง</span>
          </button>
        </div>
      </header>
      <main className="wb-shell">
        <section className="wb-intro">
          <div>
            <span className="wb-eyebrow">YOUR NEXT BUILD</span>
            <h1>
              ลองของใหม่ <span>เห็นผลทันที</span>
            </h1>
            <p>เริ่มจากชุดของคุณ แล้วกดชิ้นที่อยากเปลี่ยน</p>
          </div>
          <button className="wb-baseline" onClick={() => setModal("panel")}>
            <span className="wb-avatar">
              <Crosshair size={24} />
            </span>
            <span>
              <b>
                {catalog.baseline.name}
                <small>Lv.{catalog.baseline.level}</small>
              </b>
              <small>{capturedDate}</small>
            </span>
            <ChevronRight size={17} />
          </button>
        </section>
        <section className="wb-preset-bar" aria-label="พรีเซตตัวละคร">
          <div className="wb-preset-tabs" role="group" aria-label="เลือกพรีเซต">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                aria-pressed={presetId === p.id}
                onClick={() => {
                  if (p.id !== presetId) switchPreset(p.id);
                }}
              >
                <span>{p.label}</span>
                <small>{p.id === "PvP" ? "ชุดร่าง" : "ฐานตัวละคร"}</small>
              </button>
            ))}
          </div>
          <button
            className="wb-button quiet wb-sync-button"
            onClick={() => setModal("sync")}
          >
            <RefreshCw size={16} />
            <span>ซิงก์จากเกม</span>
          </button>
        </section>
        <section className="wb-context" aria-label="เงื่อนไขการเปรียบเทียบ">
          <label className="wb-target">
            <Target size={17} />
            <span>เป้าหมาย</span>
            <select
              aria-label="เป้าหมาย"
              disabled={presetId === "PvP"}
              value={presetId === "PvP" ? "" : target}
              onChange={(e) => setTarget(e.target.value)}
            >
              {presetId === "PvP" && (
                <option value="">PvP · รอข้อมูลคู่ต่อสู้</option>
              )}
              {presetId !== "PvP" &&
                (["MVP", "MINI"] as const).map((kind) => (
                  <optgroup key={kind} label={kind}>
                    {catalog.targets
                      .filter((t) => t.kind === kind)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
            </select>
            <ChevronDown size={15} />
          </label>
          <button
            className={`wb-context-button ${trial.buffs.length ? "has-value" : ""}`}
            onClick={() => setModal("buffs")}
          >
            <Sparkles size={16} />
            บัฟและสกิล
            <span>
              {trial.buffs.length
                ? `${trial.buffs.length} เปิดอยู่`
                : "ตั้งค่า"}
            </span>
            <ChevronRight size={15} />
          </button>
          <button
            className="wb-context-button wb-suggest-open"
            disabled={!result || !api || !target}
            onClick={() => setModal("suggest")}
          >
            <Lightbulb size={16} />
            แนะนำ
            <span>อัปเกรดอะไรก่อน</span>
            <ChevronRight size={15} />
          </button>
          <button
            className="wb-context-button wb-best-open"
            disabled={!result || !api || !target || presetId === "PvP" || !catalog.owned}
            title={catalog.owned ? "" : "ไม่มีไฟล์ตัวละคร"}
            onClick={() => setModal("best")}
          >
            <Crown size={16} />
            Best Build
            <span>จากของในตัว</span>
            <ChevronRight size={15} />
          </button>
          <button
            className="wb-context-help"
            aria-label="ข้อมูลแหล่งอ้างอิง"
            onClick={() => setModal("source")}
          >
            <Info size={18} />
          </button>
        </section>
        <div className="wb-layout">
          <section className="wb-card wb-loadout">
            <div className="wb-section-heading">
              <div>
                <span className="wb-eyebrow">YOUR LOADOUT</span>
                <h2>ชุดที่กำลังลอง</h2>
              </div>
              <span className={`wb-count ${changeCount ? "edited" : ""}`}>
                {changeCount ? `เปลี่ยน ${changeCount} ช่อง` : "เริ่มจากชุดฐาน"}
              </span>
            </div>
            <div className="wb-gear-grid">
              {SLOTS.map((slot) => {
                const g = trial.gear.find((x) => x.slot === slot.id),
                  def = g ? items.get(g.itemId) : undefined;
                const changed = changes.some((x) => x.slot === slot.id);
                const blocked =
                  slot.id === "offhand" &&
                  items.get(
                    trial.gear.find((x) => x.slot === "weapon")?.itemId ?? 0,
                  )?.two;
                return (
                  <button
                    key={slot.id}
                    className={`wb-gear ${changed ? "is-changed" : ""} ${blocked ? "is-blocked" : ""}`}
                    title={def?.name}
                    disabled={!!blocked}
                    onClick={() => openSlot(slot.id)}
                    aria-label={`${slot.name}: ${def?.name ?? (blocked ? "ใช้อาวุธสองมือ" : "เลือกอุปกรณ์")}`}
                  >
                    <span className="wb-slot-label">
                      {slot.name}
                      {changed && <i />}
                    </span>
                    <span
                      className={`wb-item-image quality-${def?.quality ?? 0}`}
                    >
                      {def ? (
                        <Sprite icon={def.icon} size={52} />
                      ) : blocked ? (
                        <span className="wb-two-hand">2H</span>
                      ) : (
                        <span className="wb-add">＋</span>
                      )}
                      {g && g.refine > 0 && <b>+{g.refine}</b>}
                    </span>
                    <strong>
                      {def?.name ??
                        (blocked ? "อาวุธใช้สองมือ" : "เพิ่มอุปกรณ์")}
                    </strong>
                    {g ? (
                      <span className="wb-item-meta">
                        {g.upgrade > 0 && <span>อัปเกรด {g.upgrade}</span>}
                        <span className="wb-sockets">
                          {g.cards.map((c, i) => (
                            <i key={i} className={c.id ? "filled" : ""} />
                          ))}
                        </span>
                      </span>
                    ) : (
                      <span className="wb-item-meta">
                        {blocked ? "รวมกับช่องอาวุธ" : "เลือกจากแค็ตตาล็อก"}
                      </span>
                    )}
                    <span className="wb-edit-hint">
                      <SlidersHorizontal size={12} />
                      ปรับแต่ง
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              className="wb-spirit-tile"
              onClick={() => setModal("spirit")}
            >
              <span className="wb-spirit-icon">
                <Sparkles size={21} />
              </span>
              <span>
                <b>
                  Spooky Lamp <span>★{spiritStars(trial)}</span>
                </b>
                <small>
                  {trial.buffs.includes("spooky")
                    ? "เลือกบัฟแล้ว · รวมในดาเมจแล้ว"
                    : "สกิลสปิริตปิดอยู่ · เลือกดาวเพื่อทดลอง"}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
            <button
              className="wb-divinity-tile"
              disabled={!catalog.divinity || !trial.divinity}
              onClick={() => setDivinityOpen(true)}
            >
              <span className="wb-spirit-icon wb-divinity-icon">
                <Shield size={20} />
              </span>
              <span>
                <b>
                  Divinity <span>8 ชิ้น</span>
                  {divinityChanges > 0 && (
                    <em className="wb-divinity-edited">
                      เปลี่ยน {divinityChanges}
                    </em>
                  )}
                </b>
                {trial.divinity && catalog.divinity ? (
                  <span className="wb-divinity-strip" aria-hidden>
                    {trial.divinity.map((p) => (
                      <i
                        key={p.part}
                        className={`q${typeOf(catalog.divinity!, p.typeId)?.quality ?? 0} ${sameDivinity([p], base.divinity?.filter((b) => b.part === p.part)) ? "" : "changed"}`}
                        title={`${PART_NAMES[p.part]} Lv.${p.level}`}
                      >
                        {p.level}
                      </i>
                    ))}
                  </span>
                ) : (
                  <small>
                    {presetId === "PvP"
                      ? "ชุดร่าง PvP ยังไม่มี Divinity ที่บันทึกไว้"
                      : "ไม่มีข้อมูล Divinity ของฐานนี้"}
                  </small>
                )}
              </span>
              <ChevronRight size={16} />
            </button>
            <CardSetPanel trial={trial} base={base} catalog={catalog} />
            <div className="wb-loadout-footer">
              <button onClick={() => setModal("sets")}>
                <Layers size={15} />
                ดูโบนัสเซต
              </button>
              <button
                disabled={!changeCount && !trial.buffs.length && !starChanged}
                onClick={() => {
                  setTrial(clone(base));
                  notify("คืนชุดทดลองเป็นชุดฐานแล้ว");
                }}
              >
                <RotateCcw size={14} />
                คืนค่าทั้งชุด
              </button>
            </div>
          </section>
          <div className="wb-results-column">
            <section
              className="wb-card wb-outcome"
              id="wb-outcome"
              aria-label="ผลเปรียบเทียบทันที"
            >
              <div className="wb-section-heading">
                <div>
                  <span className="wb-eyebrow">THE DIFFERENCE</span>
                  <h2>
                    {changeCount || trial.buffs.length || starChanged
                      ? "เปลี่ยนแล้ว เป็นอย่างไร"
                      : "เลือกชิ้นแรกที่อยากลอง"}
                  </h2>
                </div>
                <span className="wb-approx">approx</span>
              </div>
              <p className="wb-outcome-caption">
                ดาเมจต่อครั้ง · ชุดทดลองเทียบกับชุดฐาน
              </p>
              {result ? (
                <div className="wb-metrics">
                  {mainIds.map((id, i) => {
                    const diff = sourceChange(id),
                      row = result.b.sources.find((s) => s.id === id);
                    return (
                      <div
                        className={`wb-metric ${diff && diff.pct > 0 ? "gain" : diff && diff.pct < 0 ? "loss" : ""}`}
                        key={id}
                      >
                        <span className="wb-metric-label">
                          {i === 0 ? (
                            <Crosshair size={17} />
                          ) : i === 1 ? (
                            <Sparkles size={17} />
                          ) : (
                            <Layers size={17} />
                          )}
                          <span>
                            {i === 2 && row
                              ? row.label
                                  .replace("Shadow · ", "")
                                  .replace(/\s*\(.*\)/, "")
                              : mainLabels[i]}
                          </span>
                        </span>
                        <strong>{diff ? signed(diff.pct) : "—"}</strong>
                        <small>
                          {diff
                            ? diff.pct === 0
                              ? "เท่าเดิม"
                              : diff.pct > 0
                                ? "เพิ่มขึ้นจากชุดฐาน"
                                : "ลดลงจากชุดฐาน"
                            : "ไม่มีแหล่งนี้ในชุด"}
                        </small>
                        {row && (
                          <span className="wb-metric-value">
                            {number(row.perHit)} <span>ต่อครั้ง</span>
                          </span>
                        )}
                        {row && <VerifiedBadge value={row.verified} />}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EnginePending message={engineMessage} />
              )}
              {selectedPending.length > 0 && (
                <p className="wb-pending-notice">
                  <Info size={15} />
                  <span>
                    ยังไม่รวม{" "}
                    {selectedPending
                      .map((b) =>
                        b.id === "spooky"
                          ? `Spooky Lamp ★${spiritStars(trial)}`
                          : b.label,
                      )
                      .join(" / ")}{" "}
                    ในผลคำนวณ
                  </span>
                </p>
              )}
              <div className="wb-model-note">
                <Info size={15} />
                <span>
                  ผลสลับของเป็นค่าประมาณ · เซตการ์ดที่มีป้าย "คิดในดาเมจแล้ว" รวมแล้ว ที่เหลือยังไม่รวม
                </span>
                <button onClick={() => setModal("limits")}>
                  รายละเอียด
                  <ChevronRight size={13} />
                </button>
              </div>
            </section>
            {api && presetId !== "PvP" && (
              <SingleHit
                api={api}
                base={base}
                trial={trial}
                catalog={catalog}
                target={target}
                result={result}
              />
            )}
            <section className="wb-card wb-stat-card">
              <div className="wb-section-heading">
                <h2>สเตทที่เปลี่ยน</h2>
                {statChanges.length > 0 ? (
                  <span className="wb-count edited">
                    {statChanges.length} ค่า
                  </span>
                ) : (
                  <button
                    className="wb-text-button"
                    onClick={() => setModal("panel")}
                  >
                    ดูสเตทฐาน
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
              {stats && statChanges.length ? (
                <div className="wb-stat-table">
                  <div className="wb-stat-table-head">
                    <span>สเตท</span>
                    <span>ชุดฐาน</span>
                    <span>ชุดทดลอง</span>
                  </div>
                  {statChanges.map((key) => {
                    const a = base.baseStats?.[key] ?? 0,
                      b = stats.panel[key] ?? 0;
                    const pct = ![
                      "P.ATK",
                      "DEX",
                      "INT",
                      "P.DMG Bonus",
                    ].includes(key);
                    return (
                      <div key={key}>
                        <span>{key}</span>
                        <span>
                          {number(a, pct ? 2 : 0)}
                          {pct ? "%" : ""}
                        </span>
                        <b className={b > a ? "positive" : "negative"}>
                          {number(b, pct ? 2 : 0)}
                          {pct ? "%" : ""}
                        </b>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="wb-base-stats">
                  {["P.ATK", "DEX", "INT"].map((key) => (
                    <div key={key}>
                      <span>{key}</span>
                      <b>
                        {(stats?.panel[key] ?? base.baseStats?.[key]) == null
                          ? "—"
                          : number(stats?.panel[key] ?? base.baseStats![key])}
                      </b>
                    </div>
                  ))}
                  <p>
                    {presetId === "PvP"
                      ? "ยังไม่มีสเตทฐาน PvP · จัดชุดร่างได้ก่อน"
                      : "ยังไม่มีส่วนต่าง · กดอุปกรณ์เพื่อเริ่มลอง"}
                  </p>
                </div>
              )}
            </section>
            <section className="wb-card wb-details-card">
              <details className="wb-breakdown">
                <summary>
                  <span>
                    <Layers size={17} />
                    <b>แยกดาเมจแต่ละแหล่ง</b>
                    <small>ต่อครั้ง · ก่อนและหลัง</small>
                  </span>
                  <ChevronDown size={17} />
                </summary>
                {result ? (
                  <div className="wb-damage-list">
                    {result.b.sources.map((row) => {
                      const diff = sourceChange(row.id);
                      return (
                        <details className="wb-damage-row" key={row.id}>
                          <summary>
                            <span>
                              <b>{row.label}</b>
                              <small>
                                {number(diff?.a ?? 0)} → {number(row.perHit)}
                              </small>
                            </span>
                            <span
                              className={
                                (diff?.pct ?? 0) >= 0 ? "positive" : "negative"
                              }
                            >
                              {signed(diff?.pct ?? 0)}
                              <ChevronDown size={14} />
                            </span>
                          </summary>
                          <div className="wb-damage-formula">
                            <VerifiedBadge value={row.verified} />
                            <p>{row.formula}</p>
                            <span>
                              ประมาณ {number(row.hits, 2)} ครั้ง / 60 วินาที ·{" "}
                              {number(row.share * 100, 1)}% ของผลรวม
                            </span>
                          </div>
                        </details>
                      );
                    })}
                  </div>
                ) : (
                  <EnginePending message={engineMessage} />
                )}
              </details>
              <details className="wb-timeline">
                <summary>
                  <span>
                    <Clock3 size={17} />
                    <b>แบบจำลอง 60 วินาที</b>
                    <small>ความถี่ยังเป็นค่าประมาณ</small>
                  </span>
                  <ChevronDown size={17} />
                </summary>
                <div className="wb-timeline-content">
                  <label className="wb-rate-input">
                    <span>ความเร็วยิง (นัด/วินาที)</span>
                    <input
                      type="number"
                      min={1}
                      max={ATTACK_RATE_MAX}
                      step={0.05}
                      aria-label="ความเร็วยิง นัดต่อวินาที"
                      value={trial.attackRate ?? ATTACK_RATE_DEFAULT}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0)
                          setTrial({ ...trial, attackRate: v });
                      }}
                    />
                    <small>
                      ค่าเริ่มต้น {ATTACK_RATE_DEFAULT}/วิ (ในเกมราว 5–5.5),
                      เพดาน {ATTACK_RATE_MAX}/วิ · approx
                    </small>
                  </label>
                  {result?.aspdNoEffect && (
                    <p className="wb-inline-notice">
                      ไม่มีผล: ความเร็วยิงชนเพดาน {ATTACK_RATE_MAX}/วิ แล้ว
                    </p>
                  )}
                  {[...(result?.notes ?? []), ...(result?.b.notes ?? [])]
                    .filter((n, i, all) => all.indexOf(n) === i)
                    .map((n) => (
                      <small key={n}>{n}</small>
                    ))}
                  {result?.b.buffs?.map((b) => (
                    <small key={b.id}>
                      {b.label}: ติด {Math.round(b.uptime * 100)}% ของ 60 วิ ·{" "}
                      {b.effect}
                    </small>
                  ))}
                  <div>
                    <span>ส่วนต่างดาเมจรวม</span>
                    <strong
                      className={
                        (result?.totalChangePct ?? 0) >= 0
                          ? "positive"
                          : "negative"
                      }
                    >
                      {result ? signed(result.totalChangePct) : "—"}
                    </strong>
                  </div>
                  {result && (
                    <small>
                      DPS ฐาน {number(result.a.dps)} → ทดลอง{" "}
                      {number(result.b.dps)}
                    </small>
                  )}
                </div>
              </details>
            </section>
            {(changeCount > 0 || trial.buffs.length > 0 || starChanged) && (
              <div className="wb-trial-note">
                <Check size={15} />
                <span>การเปลี่ยนทั้งหมดอยู่ในชุดทดลอง</span>
                <button onClick={() => setModal("save")}>
                  เก็บชุดนี้
                  <ArrowUpRight size={14} />
                </button>
              </div>
            )}
          </div>
        </div>
        <footer className="wb-footer">
          <span>Wind Hawk · {catalog.baseline.name}</span>
          <button onClick={() => setModal("source")}>
            แหล่งข้อมูลและสถานะการคำนวณ
            <ArrowUpRight size={13} />
          </button>
        </footer>
      </main>
      <div className="wb-mobile-bar">
        <button
          className="wb-impact-link"
          aria-label="ดูผลเปรียบเทียบ"
          onClick={() =>
            document
              .getElementById("wb-outcome")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          <b>
            ธรรมดา{" "}
            {sourceChange("normal") ? signed(sourceChange("normal")!.pct) : "—"}
            <span>
              นก{" "}
              {sourceChange("bird:falconry")
                ? signed(sourceChange("bird:falconry")!.pct)
                : "—"}
            </span>
          </b>
          <small>
            ดูผลเปรียบเทียบ
            <ChevronRight size={10} />
          </small>
        </button>
        <button className="wb-button primary" onClick={() => setModal("save")}>
          <Save size={16} />
          บันทึกชุด
        </button>
      </div>
      {editorOpen && (
        <Modal
          title="ปรับอุปกรณ์"
          subtitle={SLOTS.find((s) => s.id === activeSlot)?.name}
          variant="editor-drawer"
          onClose={() => setEditorOpen(false)}
        >
          <div className="wb-editor-scroll">
            <section
              className="panel editor-panel"
              data-section={editorSection}
            >
              <div className="panel-heading">
                <span className="section-mark" aria-hidden />
                <h2>รายละเอียดอุปกรณ์</h2>
                <span className="side-label">
                  {SLOTS.find((s) => s.id === activeSlot)?.name}
                </span>
              </div>
              {item && pick ? (
                <>
                  <div className="item-hero">
                    <div className={`hero-item-icon quality-${item.quality}`}>
                      <Sprite icon={item.icon} size={76} />
                    </div>
                    <div className="item-hero-copy">
                      <span className="eyebrow small">
                        {QUALITY[item.quality] ?? "อุปกรณ์"} · Lv.{item.level}
                      </span>
                      <h2>{item.name}</h2>
                      <p>
                        {SLOTS.find((s) => s.id === activeSlot)?.name}{" "}
                        {item.two ? "· อาวุธสองมือ" : ""}
                      </p>
                      <VerifiedBadge value={item.verified} />
                    </div>
                    <button
                      className="button primary"
                      onClick={() => setModal("picker")}
                    >
                      <ArrowLeftRight size={15} />
                      เปลี่ยนไอเท็ม
                    </button>
                  </div>
                  <details className="wb-item-details">
                    <summary>
                      สเตทและเอฟเฟกต์ไอเท็ม
                      <ChevronDown size={13} />
                    </summary>
                    <PropertyList item={item} />
                    {item.effects.map((text, i) => (
                      <p key={i}>{text}</p>
                    ))}
                  </details>
                  <nav className="wb-editor-tabs" aria-label="ส่วนปรับอุปกรณ์">
                    <button
                      className={editorSection === "investment" ? "active" : ""}
                      onClick={() => setEditorSection("investment")}
                    >
                      รีไฟน์ / อัปเกรด
                    </button>
                    <button
                      disabled={!item?.enchantGroup}
                      className={editorSection === "enchant" ? "active" : ""}
                      onClick={() => setEditorSection("enchant")}
                    >
                      Enchant
                    </button>
                    <button
                      className={editorSection === "cards" ? "active" : ""}
                      onClick={() => setEditorSection("cards")}
                    >
                      การ์ด
                    </button>
                  </nav>
                  <div className="item-section investment-section">
                    <div className="item-section-title">
                      <h3>
                        <SlidersHorizontal size={16} />
                        ปรับแต่งอุปกรณ์
                      </h3>
                      <span>ค่าของชิ้นที่เลือก</span>
                    </div>
                    <div className="investment-grid">
                      <label>
                        รีไฟน์
                        <span className="field-input">
                          <b>+</b>
                          <input
                            aria-label="ระดับรีไฟน์"
                            type="number"
                            min={0}
                            max={15}
                            value={pick.refine}
                            disabled={!item.refineId}
                            onChange={(e) =>
                              updatePick({
                                refine: Math.max(
                                  0,
                                  Math.min(15, +e.target.value),
                                ),
                              })
                            }
                          />
                          <small>/ 15</small>
                        </span>
                      </label>
                      <label>
                        อัปเกรด
                        <span className="field-input">
                          <input
                            aria-label="ระดับอัปเกรด"
                            type="number"
                            min={0}
                            max={Math.max(
                              0,
                              ...Object.keys(
                                catalog.upgradeTables[item.upgradeId ?? ""] ??
                                  {},
                              ).map(Number),
                            )}
                            value={pick.upgrade}
                            disabled={!item.upgradeId}
                            onChange={(e) =>
                              updatePick({
                                upgrade: Math.max(0, +e.target.value),
                              })
                            }
                          />
                          <small>Lv.</small>
                        </span>
                      </label>
                      <label>
                        รูการ์ดที่เปิดเพิ่ม
                        <span className="field-input">
                          <input
                            aria-label="รูการ์ดที่เปิดเพิ่ม"
                            type="number"
                            min={0}
                            max={6}
                            value={pick.extraHoles}
                            onChange={(e) =>
                              updatePick({
                                extraHoles: Math.max(
                                  0,
                                  Math.min(6, +e.target.value),
                                ),
                              })
                            }
                          />
                          <small>รู</small>
                        </span>
                      </label>
                    </div>
                  </div>
                  <div className="item-section enchant-section">
                    <div className="item-section-title">
                      <h3>
                        <Sparkles size={16} />
                        Enchant
                      </h3>
                      <span>{pick.enchants.length} / 3 ช่อง</span>
                    </div>
                    <button
                      className="wb-rank-open"
                      disabled={!result}
                      onClick={() => setModal("rank")}
                    >
                      <Trophy size={17} />
                      <span>
                        <b>หาตัวเลือกที่ดีที่สุด</b>
                        <small>
                          ลองทุกสเตทที่ใส่ได้ · เทียบ DPM ทั้งชิ้นนี้หรือทั้งชุด
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                    <PieceEnchantLibrary
                      catalog={catalog}
                      trial={trial}
                      pick={pick}
                      presetSize={presetId === "PvP" ? undefined : presetId}
                      slotName={(id) => SLOTS.find((s) => s.id === id)?.name ?? id}
                      onChange={(enchants, label) => {
                        updatePick({ enchants });
                        notify(label);
                      }}
                    />
                    {[0, 1, 2].map((row) => (
                      <EnchantEditor
                        key={`${activeSlot}-${row}`}
                        catalog={catalog}
                        item={item}
                        row={row}
                        value={pick.enchants.find((e) => e.row === row)}
                        onChange={(value) =>
                          updatePick({
                            enchants: [
                              ...pick.enchants.filter((e) => e.row !== row),
                              ...(value ? [value] : []),
                            ],
                          })
                        }
                      />
                    ))}
                  </div>
                  <div className="item-section cards-section">
                    <div className="item-section-title">
                      <h3>
                        <Layers size={16} />
                        การ์ดที่ใส่
                      </h3>
                      <span>{pick.cards.filter((c) => c.id).length} ใบ</span>
                    </div>
                    <div className="card-sockets">
                      {Array.from(
                        {
                          length: Math.max(
                            item.maxHoles + pick.extraHoles,
                            pick.cards.length,
                            1,
                          ),
                        },
                        (_, i) => {
                          const c = cards.get(pick.cards[i]?.id ?? 0);
                          return (
                            <button
                              key={i}
                              className={`card-socket ${c ? "has-card" : ""}`}
                              onClick={() => {
                                setCardPosition(i);
                                setModal("card");
                              }}
                              aria-label={`การ์ดช่อง ${i + 1}: ${c?.name ?? "ว่าง"}`}
                            >
                              <span className="card-position">{i + 1}</span>
                              <Sprite icon={c?.icon} size={34} kind="card" />
                              <span>
                                {c?.name ?? "เลือกการ์ด"}
                                {pick.cards[i]?.star > 0 && <small>★</small>}
                              </span>
                              <ChevronRight size={14} />
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                  {item.effects.length > 0 && (
                    <div className="item-section effect-section">
                      <div className="item-section-title">
                        <h3>
                          <Info size={16} />
                          เอฟเฟกต์พิเศษ
                        </h3>
                      </div>
                      {item.effects.map((text, i) => (
                        <p key={i}>{text}</p>
                      ))}
                    </div>
                  )}
                  <div className="editor-actions">
                    <button
                      className="quiet"
                      disabled={!basePick}
                      onClick={() => {
                        if (basePick) {
                          setTrial({
                            ...trial,
                            gear: trial.gear.map((g) =>
                              g.slot === activeSlot ? clone(basePick) : g,
                            ),
                          });
                          notify("คืนค่าชิ้นนี้ตามชุดฐานแล้ว");
                        }
                      }}
                    >
                      <RotateCcw size={14} />
                      คืนค่าชิ้นนี้
                    </button>
                    <span>การเปลี่ยนนี้อยู่ในชุดทดลองเท่านั้น</span>
                  </div>
                </>
              ) : (
                <div className="empty-editor">
                  <div className="empty-orbit">
                    <Package size={36} />
                  </div>
                  <h3>เลือกอุปกรณ์ช่องนี้</h3>
                  <p>
                    ค้นหาของที่ Wind Hawk ใส่ได้
                    <br />
                    เพื่อเริ่มจัดชุดทดลองของคุณ
                  </p>
                  <button
                    className="button primary"
                    onClick={() => setModal("picker")}
                  >
                    <Search size={16} />
                    เลือกไอเท็ม
                  </button>
                </div>
              )}
            </section>
          </div>
          <div className="wb-editor-impact">
            <div>
              <span>
                ผลต่อครั้ง <i>approx</i>
              </span>
              <b>
                ธรรมดา{" "}
                {sourceChange("normal")
                  ? signed(sourceChange("normal")!.pct)
                  : "—"}
                <span>
                  นก{" "}
                  {sourceChange("bird:falconry")
                    ? signed(sourceChange("bird:falconry")!.pct)
                    : "—"}
                </span>
              </b>
            </div>
            <button
              className="wb-button primary"
              onClick={() => setEditorOpen(false)}
            >
              <Check size={16} />
              เสร็จ
            </button>
          </div>
        </Modal>
      )}
      {modal === "rank" && item && pick && api && (
        <Modal
          title="หาตัวเลือก Enchant ที่ดีที่สุด"
          subtitle={`${SLOTS.find((s) => s.id === activeSlot)?.name} · ${item.name}`}
          variant="rank-sheet"
          onClose={() => setModal(null)}
        >
          <EnchantRanking
            api={api}
            catalog={catalog}
            trial={trial}
            target={target}
            slot={activeSlot}
            slotName="ชิ้นนี้"
            initialRow={0}
            onApply={(build, label, pct) => {
              setTrial(build);
              setModal(null);
              notify(`ใช้ ${label} แล้ว · ${signed(pct)} DPM (approx)`);
            }}
          />
        </Modal>
      )}
      {divinityOpen && catalog.divinity && trial.divinity && (
        <Modal
          title="Divinity"
          subtitle="8 ชิ้น · สลับชิ้น ปรับเลเวลและสเตท"
          variant="editor-drawer divinity-drawer"
          onClose={() => setDivinityOpen(false)}
        >
          <div className="wb-editor-scroll">
            <DivinityEditor
              data={catalog.divinity}
              pieces={trial.divinity}
              basePieces={base.divinity ?? []}
              onChange={(divinity) => setTrial({ ...trial, divinity })}
              onRank={
                api && result
                  ? (scope) => {
                      setDivRankScope(scope);
                      setModal("divrank");
                    }
                  : undefined
              }
            />
          </div>
          <div className="wb-editor-impact">
            <div>
              <span>
                ผลต่อครั้ง <i>approx</i>
              </span>
              <b>
                ธรรมดา{" "}
                {sourceChange("normal")
                  ? signed(sourceChange("normal")!.pct)
                  : "—"}
                <span>
                  นก{" "}
                  {sourceChange("bird:falconry")
                    ? signed(sourceChange("bird:falconry")!.pct)
                    : "—"}
                </span>
                <span>
                  รวม {result ? signed(result.totalChangePct) : "—"}
                </span>
              </b>
            </div>
            <button
              className="wb-button primary"
              onClick={() => setDivinityOpen(false)}
            >
              <Check size={16} />
              เสร็จ
            </button>
          </div>
        </Modal>
      )}
      {modal === "divrank" && api && catalog.divinity && trial.divinity && (
        <Modal
          title="จัดอันดับ Divinity"
          subtitle="สเตทรอง ชิ้นในคลัง และ Flash · คงคุณภาพ/เลเวลเดิม"
          variant="rank-sheet"
          onClose={() => setModal(null)}
        >
          <DivinityRanking
            api={api}
            catalog={catalog}
            trial={trial}
            target={target}
            initialPart={divRankScope}
            onApply={(build, label, pct) => {
              setTrial(build);
              setModal(null);
              notify(`ใช้ ${label} แล้ว · ${signed(pct)} DPM (approx)`);
            }}
          />
        </Modal>
      )}
      {modal === "suggest" && api && (
        <Modal
          title="แนะนำ: อัปเกรดอะไรก่อน"
          subtitle="เรียงตาม % DPM ที่เพิ่มเทียบกับชุดทดลอง"
          variant="rank-sheet suggest-sheet"
          onClose={() => setModal(null)}
        >
          <Suggestions
            api={api}
            catalog={catalog}
            trial={trial}
            target={target}
            slotName={(id) => SLOTS.find((s) => s.id === id)?.name ?? id}
            onApply={(build, label, pct) => {
              setTrial(build);
              setModal(null);
              notify(`ใช้ ${label} แล้ว · ${signed(pct)} DPM (approx)`);
            }}
          />
        </Modal>
      )}
      {modal === "best" && api && (
        <Modal
          title="Best Build: จากของที่มีจริง"
          subtitle="ดาเมจต่อฮิตสูงสุดตอนตีบอส ใช้เฉพาะการ์ด Enchant ในคลัง และ Divinity ที่ตัวละครมี"
          variant="rank-sheet suggest-sheet best-sheet"
          onClose={() => setModal(null)}
        >
          <BestBuild
            api={api}
            catalog={catalog}
            base={base}
            trial={trial}
            target={target}
            presetSize={presetId === "PvP" ? undefined : presetId}
            slotName={(id) => SLOTS.find((s) => s.id === id)?.name ?? id}
            onApply={(build, label) => {
              setTrial(build);
              setModal(null);
              notify(`ใช้ ${label} แล้ว (approx)`);
            }}
          />
        </Modal>
      )}
      {modal === "spirit" && (
        <Modal
          title="Spooky Lamp"
          subtitle={`สปิริตของคุณ ★${spiritStars(base)} · ลองเทียบระดับดาว`}
          variant="spirit-dialog"
          onClose={() => setModal(null)}
        >
          <div className="wb-spirit-content">
            <label className="wb-spirit-toggle">
              <span>
                <b>ใช้สกิลสปิริต Elegy</b>
                <small>บัฟ +40% และวง Elegy 6 ติ๊ก (ประมาณ) รวมในผลคำนวณ</small>
              </span>
              <input
                aria-label="ใช้สกิล Spooky Lamp"
                type="checkbox"
                checked={trial.buffs.includes("spooky")}
                onChange={(e) =>
                  setTrial({
                    ...trial,
                    buffs: e.target.checked
                      ? [...trial.buffs, "spooky"]
                      : trial.buffs.filter((b) => b !== "spooky"),
                  })
                }
              />
            </label>
            <SpookyLamp
              base={base}
              trial={trial}
              onChange={setTrial}
              starDiffs={spookyStarDiffs}
            />
            <div className="wb-modal-actions">
              <button
                className="wb-button quiet"
                onClick={() =>
                  setTrial({
                    ...trial,
                    spirit: { id: "spooky-lamp", stars: spiritStars(base) },
                  })
                }
              >
                คืนดาวปัจจุบัน ★{spiritStars(base)}
              </button>
              <button
                className="wb-button primary"
                onClick={() => setModal(null)}
              >
                ใช้การตั้งค่านี้
                <Check size={16} />
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal === "buffs" && (
        <Modal
          title="บัฟและสกิล"
          subtitle="เลือกสถานะที่ใช้กับชุดทดลอง"
          onClose={() => setModal(null)}
        >
          <div className="wb-buff-content">
            {catalog.buffs.map((b) => (
              <label className="wb-buff-row" key={b.id}>
                <span className="wb-buff-symbol">
                  <Sparkles size={19} />
                </span>
                <span>
                  <b>
                    {b.label}
                    {b.id === "spooky" && ` ★${spiritStars(trial)}`}
                  </b>
                  <small>
                    {b.supported === false
                      ? "เลือกตั้งค่าได้ · ยังไม่รวมในผลคำนวณ"
                      : b.id === "precision"
                        ? "ใช้ดาเมจ Precision Shot ในแบบจำลอง (10 วิ ทุก 40 วิ)"
                        : "รวมในผลคำนวณตามเวลาบัฟบนไทม์ไลน์ 60 วิ · approx"}
                  </small>
                </span>
                <input
                  type="checkbox"
                  aria-label={b.label}
                  checked={trial.buffs.includes(b.id)}
                  onChange={(e) =>
                    setTrial({
                      ...trial,
                      buffs: e.target.checked
                        ? [...trial.buffs, b.id]
                        : trial.buffs.filter((x) => x !== b.id),
                    })
                  }
                />
              </label>
            ))}
            <CombatEffects
              trial={trial}
              catalog={catalog}
              onChange={(combat) =>
                setTrial({
                  ...trial,
                  combat: Object.keys(combat).length ? combat : undefined,
                })
              }
            />
            <button
              className="wb-button quiet"
              onClick={() => setModal("spirit")}
            >
              <Star size={15} />
              ปรับดาว Spooky Lamp · ★{spiritStars(trial)}
            </button>
            <div className="wb-modal-actions">
              <button
                className="wb-button primary"
                onClick={() => setModal(null)}
              >
                ใช้การตั้งค่านี้
                <Check size={16} />
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal === "sync" && (
        <Modal
          title="ซิงก์ตัวละครจากเกม"
          subtitle="ตรวจความต่างก่อนอัปเดตฐาน"
          onClose={() => setModal(null)}
        >
          <SyncReview
            presetId={presetId}
            catalog={catalog}
            onAdopt={adoptSnapshot}
          />
        </Modal>
      )}
      {modal === "save" && (
        <Modal
          title="เก็บชุดที่อยากลอง"
          subtitle="กลับมาเปิดและปรับต่อได้ในเบราว์เซอร์นี้"
          onClose={() => setModal(null)}
        >
          <div className="wb-save-content">
            <label htmlFor="trial-name">ชื่อชุดทดลอง</label>
            <input
              id="trial-name"
              className="text-input"
              aria-label="ชื่อชุดทดลอง"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="เช่น Large · ลองเปลี่ยน Enchant"
            />
            <div className="wb-save-overview">
              <span>{changeCount} ช่องที่เปลี่ยน</span>
              <span>{trial.buffs.length} บัฟ</span>
              <span>{catalog.baseline.name}</span>
            </div>
            <div className="wb-modal-actions">
              <button className="wb-button quiet" onClick={exportTrial}>
                <Download size={16} />
                ส่งออกไฟล์
              </button>
              <button
                className="wb-button primary"
                onClick={() => {
                  save();
                  setModal(null);
                }}
              >
                <Save size={16} />
                บันทึกชุดนี้
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal === "limits" && (
        <Modal
          title="สถานะการคำนวณ"
          subtitle="สิ่งที่ผลลัพธ์รอบนี้ครอบคลุม"
          onClose={() => setModal(null)}
        >
          <div className="wb-limits-content">
            <span className="wb-approx">
              approx · ยังไม่ยืนยันทั้งชุด {catalog.baseline.name}
            </span>
            {modelWarnings.map((w, i) => (
              <p key={i}>
                <Info size={16} />
                {w}
              </p>
            ))}
            <button
              className="wb-text-button"
              onClick={() => setModal("source")}
            >
              ดูแหล่งข้อมูล
              <ArrowUpRight size={15} />
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
      {modal === "picker" && (
        <ItemPicker
          catalog={catalog}
          slot={activeSlot}
          selected={pick?.itemId}
          onChoose={choose}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "card" && item && pick && (
        <CardPicker
          cards={catalog.cards}
          item={item}
          selected={pick.cards[cardPosition]}
          onClose={() => setModal(null)}
          onChoose={(card, star) => {
            const next = [...pick.cards];
            while (next.length <= cardPosition) next.push({ id: 0, star: 0 });
            next[cardPosition] = { id: card?.id ?? 0, star };
            updatePick({ cards: next });
            setModal(null);
            const after = {
              ...trial,
              gear: trial.gear.map((g) => (g.slot === activeSlot ? { ...g, cards: next } : g)),
            };
            const { gained, lost } = setChanges(trial, after, catalog);
            const sets = [
              ...gained.map((s) => `ครบเซต ${shortSetName(s.name)} → เอฟเฟกต์ขึ้นแล้ว`),
              ...lost.map((s) => `เซต ${shortSetName(s.name)} ไม่ครบ → เอฟเฟกต์หายไป`),
            ];
            notify(
              [card ? `ใส่ ${card.name} แล้ว` : "ถอดการ์ดจากช่องนี้แล้ว", ...sets].join(" · "),
            );
          }}
        />
      )}
      {modal === "saved" && (
        <Modal
          title="ชุดที่บันทึกไว้"
          subtitle="เลือกชุดเพื่อนำกลับมาจัดต่อ · ชุดฐานเดิมยังคงอยู่"
          onClose={() => setModal(null)}
        >
          <div className="modal-content saved-list">
            {history.length > 0 && (
              <details className="wb-history">
                <summary>ฐานและชุดทดลองก่อนซิงก์ ({history.length})</summary>
                {history.map((h, i) => (
                  <div key={i}>
                    <span>
                      {h.presetId} ·{" "}
                      {new Date(h.archived).toLocaleDateString("th-TH")}
                    </span>
                    <button
                      className="wb-button quiet"
                      onClick={() => {
                        switchPreset(h.presetId, {
                          name: "ชุดก่อนซิงก์",
                          build: h.draft.build,
                          presetId: h.presetId,
                          baseline: h.draft.snapshot,
                          targetId: h.draft.target,
                        });
                        setModal(null);
                        notify("เปิดชุดพร้อมฐานเดิมก่อนซิงก์แล้ว");
                      }}
                    >
                      เปิดฐานและชุดเดิม
                    </button>
                  </div>
                ))}
              </details>
            )}
            {saved.length ? (
              saved.map((s, i) => (
                <div
                  className="saved-item"
                  key={`${s.presetId ?? "Large"}:${s.name}`}
                >
                  <span className="saved-num">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <b>{s.name}</b>
                    <small>
                      {s.presetId ?? "Large"} · {s.build.gear.length} ชิ้น ·
                      Spooky ★{spiritStars(s.build)}
                    </small>
                  </div>
                  <button
                    className="button primary"
                    onClick={() => {
                      switchPreset(s.presetId ?? "Large", s);
                      setSaveName(s.name);
                      setModal(null);
                      notify(`โหลด “${s.name}” แล้ว`);
                    }}
                  >
                    ใช้ชุดนี้
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`ลบชุด ${s.name}`}
                    onClick={() => {
                      const next = saved.filter((x) => x !== s);
                      try {
                        writeSaved(next);
                      } catch {
                        notify("ลบชุดไม่สำเร็จ กรุณาลองใหม่");
                      }
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <Save size={28} />
                <h3>ยังไม่มีชุดที่บันทึก</h3>
                <p>จัดอุปกรณ์แล้วกด “บันทึกชุดนี้” เพื่อเก็บไว้ลองครั้งต่อไป</p>
              </div>
            )}
          </div>
        </Modal>
      )}
      {modal === "panel" && (
        <Modal
          title="สเตทฐานที่บันทึกจากตัวละคร"
          subtitle={`${catalog.baseline.name} · ${capturedDate}`}
          onClose={() => setModal(null)}
        >
          <div className="modal-content panel-stats">
            {!catalog.baseline.panel.length && (
              <p>ยังไม่มีฐานสเตทสำหรับพรีเซตนี้</p>
            )}
            {catalog.baseline.panel.map((s) => (
              <div key={s.id}>
                <span>{s.name}</span>
                <b>
                  {number(s.value, s.percentage ? 2 : 0)}
                  {s.percentage ? "%" : ""}
                </b>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {modal === "sets" && (
        <Modal
          title="เงื่อนไขเซตของอุปกรณ์ที่เลือก"
          subtitle="อ่านสมาชิกและเอฟเฟกต์จากแค็ตตาล็อก · ไม่ใช้ข้อความนี้แทนผลคำนวณ"
          onClose={() => setModal(null)}
        >
          <div className="modal-content">
            {[
              ...new Set(
                trial.gear.flatMap((g) => [
                  ...(items.get(g.itemId)?.setIds ?? []),
                  ...g.cards.flatMap((c) => cards.get(c.id)?.setIds ?? []),
                ]),
              ),
            ].map((id) => {
              const s = catalog.sets[id];
              return s ? (
                <section className="set-info" key={id}>
                  <h3>{s.name}</h3>
                  {s.bonuses.map((b, i) => (
                    <p key={i}>
                      <b>{b.need} ชิ้น</b>{" "}
                      {b.description || "มีโบนัสเซตตามตาราง"}
                    </p>
                  ))}
                </section>
              ) : null;
            })}
          </div>
        </Modal>
      )}
      {modal === "source" && (
        <Modal
          title="เกี่ยวกับห้องลองอุปกรณ์"
          subtitle="ตัวอย่างหน้าจัดชุด Wind Hawk"
          onClose={() => setModal(null)}
        >
          <div className="modal-content source-info">
            <h3>ทำอะไรได้แล้ว</h3>
            <p>
              เลือกอุปกรณ์และขั้นของไอเท็ม ปรับรีไฟน์ อัปเกรด Enchant การ์ด บัฟ
              Divinity 8 ชิ้น และบันทึกชุดทดลอง โดยแยกจากชุดตัวละครจริง
              ปุ่มหาตัวเลือก Enchant ที่ดีที่สุดเรียงทุกสเตทที่ใส่ได้ตาม DPM
              และจัดอันดับ Divinity ลองสเตทรอง ชิ้นในคลัง และ Flash ทุกช่อง
            </p>
            <h3>สถานะผลคำนวณ</h3>
            <p>
              {engineMessage || "เชื่อมผ่าน engine-api.ts ของ Claude แล้ว"}{" "}
              สูตรดาเมจเป็นของ Claude ส่วนอุปกรณ์ใช้ส่วนต่างสเตทคงที่ในไฟล์
              equipment-stats.ts ค่าสลับของและยอดรวมยังเป็น approx;
              โบนัสเซตและเอฟเฟกต์พิเศษยังไม่ครบ Divinity
              คิดเฉพาะสเตทคงที่จากแค็ตตาล็อก {catalog.divinity?.baseline ?? ""}
              Flash ช่อง 1 และ 8 คิดในเอฟเฟกต์ระหว่างสู้ ส่วนป้าย เซตป้าย และ Flash
              ช่อง 2–7 ไม่ได้คิด (ทำงานกับ affix ของ MVP หรือเป็น proc ที่ยังไม่มีกลไก)
            </p>
            <h3>แหล่งข้อมูล</h3>
            <p>
              แค็ตตาล็อกและรูปอุปกรณ์จาก{" "}
              <a
                href="https://claude.ai/artifact/WTkvsh4qoyDsWQehkf9ShG"
                target="_blank"
                rel="noreferrer"
              >
                ROX Stat Lab · GDO.
              </a>{" "}
              สำเนาวันที่ 20 ตุลาคม 2026 และชุด Large/Med/Small
              ที่บันทึกไว้ของคุณ
              ข้อมูลตัวเลือกยังไม่ยืนยันการเปิดใช้จริงของทุกรายการในเกม
            </p>
            <VerifiedBadge value="unverified" />
          </div>
        </Modal>
      )}
    </div>
  );
}

function EnginePending({ message }: { message: string }) {
  return (
    <div className="engine-pending">
      <div className="empty-orbit">
        <ArrowLeftRight size={30} />
      </div>
      <h3>เตรียมชุดทดลองให้พร้อมก่อนได้เลย</h3>
      <p>
        ผลต่อฮิต จำนวนครั้ง และดาเมจรวม
        <br />
        จะแสดงเมื่อเชื่อมกับตัวคำนวณพร้อม
      </p>
      <span className="soft-label">{message || "ยังไม่มีผลคำนวณ"}</span>
    </div>
  );
}
function EnchantEditor({
  catalog,
  item,
  row,
  value,
  onChange,
}: {
  catalog: Catalog;
  item: Item;
  row: number;
  value?: EnchantPick;
  onChange: (v: EnchantPick | null) => void;
}) {
  const libraries = catalog.libraries
    .filter((l) => l.group === item.enchantGroup)
    .sort(byCityOrder);
  const lib = libraries.find((l) => l.id === value?.libraryId);
  const attrs = lib?.slots[row]?.attrs ?? lib?.slots[0]?.attrs ?? [];
  const attr = attrs.find((a) => a.propertyId === value?.propertyId);
  return (
    <div className="enchant-row">
      <span className="enchant-number">{row + 1}</span>
      <select
        aria-label={`เมือง Enchant ช่อง ${row + 1}`}
        value={value?.libraryId ?? ""}
        disabled={!libraries.length}
        onChange={(e) => {
          const library = libraries.find((l) => l.id === +e.target.value);
          if (!library) {
            onChange(null);
            return;
          }
          const first =
            library.slots[row]?.attrs[0] ?? library.slots[0]?.attrs[0];
          onChange({
            row,
            libraryId: library.id,
            propertyId: first?.propertyId ?? 0,
            level: value?.level ?? 15,
          });
        }}
      >
        <option value="">
          {libraries.length ? "เลือกเมือง" : "ไม่มี Enchant"}
        </option>
        {libraries.map((l) => (
          <option value={l.id} key={l.id}>
            {l.city}
          </option>
        ))}
      </select>
      <select
        aria-label={`สเตท Enchant ช่อง ${row + 1}`}
        disabled={!lib}
        value={value?.propertyId ?? ""}
        onChange={(e) => {
          if (value) onChange({ ...value, propertyId: +e.target.value });
        }}
      >
        <option value="">เลือกสเตท</option>
        {attrs.map((a) => (
          <option key={a.propertyId} value={a.propertyId}>
            {a.name}
          </option>
        ))}
      </select>
      <div className="enchant-level">
        <small>Lv.</small>
        <input
          aria-label={`เลเวล Enchant ช่อง ${row + 1}`}
          type="number"
          min={1}
          max={attr?.values.length ?? 15}
          value={value?.level ?? 15}
          disabled={!value}
          onChange={(e) => {
            if (value)
              onChange({
                ...value,
                level: Math.max(
                  1,
                  Math.min(attr?.values.length ?? 15, +e.target.value),
                ),
              });
          }}
        />
      </div>
      <span className="enchant-value">
        {attr && value
          ? `+${number(attr.values[value.level - 1], 2)}${attr.percentage ? "%" : ""}`
          : "—"}
      </span>
    </div>
  );
}
function ItemPicker({
  catalog,
  slot,
  selected,
  onChoose,
  onClose,
}: {
  catalog: Catalog;
  slot: string;
  selected?: number;
  onChoose: (i: Item) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(""),
    [quality, setQuality] = useState("all"),
    [showOverLevel, setShowOverLevel] = useState(false),
    [weaponType, setWeaponType] = useState("all"),
    [limit, setLimit] = useState(35);
  const q = useDebounced(query);
  const slotDef = SLOTS.find((s) => s.id === slot)!;
  const families = useMemo(() => {
    const filtered = catalog.items.filter(
      (i) =>
        i.slot === slotDef.kind &&
        (slot !== "outfit" || i.type === 604) &&
        (slot !== "back" || i.type === 605) &&
        (quality === "all" || i.quality === +quality) &&
        (showOverLevel || i.level <= catalog.baseline.level) &&
        (weaponType === "all" || i.type === +weaponType),
    );
    const groups = new Map<string, Item[]>();
    for (const i of filtered) {
      const key = `${i.type}:${i.quality}:${i.family}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(i);
    }
    const words = tag(q).split(/\s+/).filter(Boolean);
    return [...groups.values()]
      .filter((members) => {
        const text = tag(
          members
            .map(
              (i) =>
                `${i.name} ${i.family} ${i.base.map((p) => p.name).join(" ")}`,
            )
            .join(" "),
        );
        return words.every((w) => text.includes(w));
      })
      .map((members) => members.sort((a, b) => a.tier - b.tier || a.id - b.id))
      .sort((a, b) => {
        const as = a.some((i) => i.id === selected),
          bs = b.some((i) => i.id === selected);
        return (
          Number(bs) - Number(as) ||
          b[0].quality - a[0].quality ||
          a[0].family.localeCompare(b[0].family)
        );
      });
  }, [
    catalog,
    slotDef.kind,
    slot,
    quality,
    showOverLevel,
    weaponType,
    q,
    selected,
  ]);
  useEffect(() => setLimit(35), [q, quality, showOverLevel, weaponType]);
  const totalRows = families.reduce((n, g) => n + g.length, 0);
  return (
    <Modal
      title={`เลือก${slotDef.name}`}
      subtitle="เลือกจากไอเท็มที่ Wind Hawk ใส่ได้ · รวมชิ้นที่คุณยังไม่มี"
      onClose={onClose}
      wide
    >
      <div className="picker-toolbar">
        <div className="search-box">
          <Search size={18} />
          <input
            autoFocus
            aria-label="ค้นหาไอเท็ม"
            placeholder="ค้นหาชื่อไอเท็ม หรือสเตท เช่น Mystic, DEX, Crit…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button aria-label="ล้างคำค้น" onClick={() => setQuery("")}>
              <X size={16} />
            </button>
          )}
        </div>
        <div className="picker-filters">
          <div className="filter-pills">
            {[
              ["all", "ทั้งหมด"],
              ["4", "ตำนาน"],
              ["3", "ระดับสูง"],
              ["2", "หายาก"],
              ["1", "ทั่วไป"],
            ].map(([v, l]) => (
              <button
                key={v}
                className={quality === v ? "active" : ""}
                onClick={() => setQuality(v)}
              >
                {l}
              </button>
            ))}
          </div>
          {slot === "weapon" && (
            <select
              aria-label="ชนิดธนู"
              value={weaponType}
              onChange={(e) => setWeaponType(e.target.value)}
            >
              <option value="all">ธนูทุกชนิด</option>
              <option value="305">Longbow</option>
              <option value="307">Short Bow</option>
            </select>
          )}
          <label>
            <input
              type="checkbox"
              checked={showOverLevel}
              onChange={(e) => setShowOverLevel(e.target.checked)}
            />
            แสดงของเกิน Lv.{catalog.baseline.level}
          </label>
        </div>
        <div className="picker-summary">
          <b>{number(families.length)} ตระกูล</b>
          <span>จาก {number(totalRows)} รายการ · กดขั้นเพื่อเลือกชิ้นนั้น</span>
          <span className="windhawk-chip">
            <Crosshair size={13} />
            Wind Hawk
          </span>
        </div>
      </div>
      <div className="picker-list">
        {families.slice(0, limit).map((group) => (
          <FamilyRow
            key={`${group[0].type}:${group[0].quality}:${group[0].family}`}
            group={group}
            selected={selected}
            onChoose={onChoose}
          />
        ))}
        {!families.length && (
          <div className="empty-state">
            <Search size={30} />
            <h3>ไม่พบไอเท็มที่ค้นหา</h3>
            <p>ลองเปลี่ยนชื่อ สเตท หรือระดับคุณภาพ</p>
            <button
              className="button secondary"
              onClick={() => {
                setQuery("");
                setQuality("all");
                setShowOverLevel(true);
              }}
            >
              ล้างตัวกรอง
            </button>
          </div>
        )}
        {families.length > limit && (
          <button className="load-more" onClick={() => setLimit((n) => n + 35)}>
            แสดงเพิ่มอีก 35 ตระกูล <ChevronDown size={15} />
          </button>
        )}
      </div>
      <div className="picker-footer">
        <Info size={14} />
        <span>
          เลือกเฉพาะประเภทและอาชีพที่ตรงตามฐานข้อมูล ·
          ผลการสวมใส่และเอฟเฟกต์รอตรวจโดยตัวคำนวณ
        </span>
        <button className="button secondary" onClick={onClose}>
          ปิด
        </button>
      </div>
    </Modal>
  );
}
function FamilyRow({
  group,
  selected,
  onChoose,
}: {
  group: Item[];
  selected?: number;
  onChoose: (i: Item) => void;
}) {
  const chosen = group.find((i) => i.id === selected);
  const i = chosen ?? group[group.length - 1];
  return (
    <article className={`family-row ${chosen ? "chosen" : ""}`}>
      <button
        className={`family-icon quality-${i.quality}`}
        aria-label={`เลือก ${i.name}`}
        onClick={() => onChoose(i)}
      >
        <Sprite icon={i.icon} size={56} />
      </button>
      <div className="family-content">
        <button className="family-title" onClick={() => onChoose(i)}>
          <span className={`quality-dot q${i.quality}`} />
          <b>{i.family}</b>
          {group.length > 1 && <span>({group.length} ขั้น)</span>}
          {chosen && (
            <span className="equipped-tag">
              <Check size={12} />
              กำลังเลือก
            </span>
          )}
        </button>
        <div className="family-meta">
          <span>Lv.{i.level}</span>
          <span>การ์ด {i.maxHoles} รูพื้นฐาน</span>
          {i.base.slice(0, 3).map((p) => (
            <span key={p.id}>
              {p.name} {p.value > 0 ? "+" : ""}
              {number(p.value, 2)}
              {p.percentage ? "%" : ""}
            </span>
          ))}
          {i.effects.length > 0 && (
            <span className="has-effect">มีเอฟเฟกต์พิเศษ</span>
          )}
        </div>
        {group.length > 1 ? (
          <div className="tier-row">
            <small>ขั้น</small>
            {group.map((member) => (
              <button
                key={member.id}
                className={selected === member.id ? "active" : ""}
                onClick={() => onChoose(member)}
                aria-label={`เลือก ${member.name}`}
                title={member.name}
              >
                {roman(member.tier)}
              </button>
            ))}
          </div>
        ) : (
          <button className="single-pick" onClick={() => onChoose(i)}>
            เลือกชิ้นนี้ <ArrowUpRight size={12} />
          </button>
        )}
      </div>
      <button
        className="family-arrow"
        aria-label={`ใส่ ${i.name}`}
        onClick={() => onChoose(i)}
      >
        <ChevronRight size={19} />
      </button>
    </article>
  );
}
function CardPicker({
  cards,
  item,
  selected,
  onChoose,
  onClose,
}: {
  cards: Card[];
  item: Item;
  selected?: { id: number; star: number };
  onChoose: (c: Card | null, star: number) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(60);
  const query = useDebounced(q);
  useEffect(() => setLimit(60), [query]);
  const compatible = cards.filter(
    (c) =>
      c.slots.some((s) => item.cardSlots.includes(s)) &&
      tag(
        c.name +
          " " +
          c.description +
          " " +
          c.levels
            .flat()
            .map((p) => p.name)
            .join(" "),
      ).includes(tag(query)),
  );
  return (
    <Modal
      title="เลือกการ์ด"
      subtitle={`การ์ดที่ใช้กับ ${item.name} ได้ · รวมใบที่ยังไม่มีในคลัง`}
      onClose={onClose}
      wide
    >
      <div className="picker-toolbar">
        <div className="search-box">
          <Search size={18} />
          <input
            autoFocus
            aria-label="ค้นหาการ์ด"
            placeholder="ค้นหาชื่อการ์ด หรือสเตท…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="picker-summary">
          <b>{compatible.length} ใบ</b>
          <span>ตำแหน่งที่ตรงกับอุปกรณ์</span>
          <button
            className="quiet remove-card"
            onClick={() => onChoose(null, 0)}
          >
            ถอดการ์ดช่องนี้
          </button>
        </div>
      </div>
      <div className="picker-list card-picker-list">
        {compatible.slice(0, limit).map((c) => (
          <article
            className={`card-choice ${c.id === selected?.id ? "chosen" : ""}`}
            key={c.id}
          >
            <Sprite icon={c.icon} size={48} kind="card" />
            <div>
              <h3>{c.name}</h3>
              <div className="family-meta">
                {c.levels[0]?.map((p) => (
                  <span key={p.id}>
                    {p.name} {p.value > 0 ? "+" : ""}
                    {number(p.value, 2)}
                    {p.percentage ? "%" : ""}
                  </span>
                ))}
              </div>
              {c.description && <p>{c.description}</p>}
            </div>
            <div className="card-choice-buttons">
              <button
                className="button secondary"
                onClick={() => onChoose(c, 0)}
              >
                เลือก
              </button>
              {c.levels.length > 1 && (
                <button className="button gold" onClick={() => onChoose(c, 1)}>
                  เลือก ★
                </button>
              )}
            </div>
          </article>
        ))}
        {compatible.length > limit && (
          <button className="load-more" onClick={() => setLimit((n) => n + 60)}>
            แสดงการ์ดเพิ่มอีก 60 ใบ <ChevronDown size={15} />
          </button>
        )}
        {!compatible.length && (
          <div className="empty-state">
            <Search size={28} />
            <h3>ไม่พบการ์ดที่ค้นหา</h3>
            <p>ลองเปลี่ยนชื่อหรือสเตทที่ค้นหา</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
