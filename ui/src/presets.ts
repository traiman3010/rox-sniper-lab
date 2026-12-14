import type {
  BuildInput,
  Catalog,
  PresetId,
  PresetSnapshot,
  SavedBuild,
} from "./types";

export const PRESETS: { id: PresetId; label: string; name: string }[] = [
  { id: "Large", label: "Large", name: "MVP. Large" },
  { id: "Medium", label: "Med", name: "MVP. Med" },
  { id: "Small", label: "Small", name: "MVP. Small" },
  { id: "PvP", label: "PvP", name: "PvP · ชุดร่าง" },
];
/** The owner's Spooky Lamp star (★5 since 14 Dec 2026; it was ★4 before). */
export const OWNER_SPOOKY_STARS = 5 as const;
export const spiritStars = (b: BuildInput) => b.spirit?.stars ?? OWNER_SPOOKY_STARS;
/**
 * One-time move of a saved browser session from the old ★4 default to the owner's
 * ★5 (14 Dec 2026). Sessions written after this carry `spookyStars`, so a ★4 the
 * owner picks later in a trial is never changed again.
 */
export function migrateSpookySession<
  S extends {
    spookyStars?: number;
    snapshots?: PresetSnapshot[];
    drafts?: Partial<Record<PresetId, { build?: BuildInput; snapshot?: PresetSnapshot }>>;
  },
>(session: S): S {
  if (!session || session.spookyStars === OWNER_SPOOKY_STARS) return session;
  const bump = (b?: BuildInput) => {
    if (b?.spirit?.id === "spooky-lamp" && b.spirit.stars === 4) b.spirit.stars = OWNER_SPOOKY_STARS;
  };
  for (const s of session.snapshots ?? []) bump(s?.baseline?.build);
  for (const d of Object.values(session.drafts ?? {})) {
    bump(d?.build);
    bump(d?.snapshot?.baseline?.build);
  }
  session.spookyStars = OWNER_SPOOKY_STARS;
  return session;
}
export function withSpirit(b: BuildInput): BuildInput {
  return {
    ...structuredClone(b),
    spirit: { id: "spooky-lamp", stars: spiritStars(b) },
  };
}
export function draftPvP(level = 160): PresetSnapshot {
  return {
    id: "PvP",
    notes: ["ยังไม่มีฐาน PvP จากตัวละคร · จัดอุปกรณ์และบันทึกชุดร่างได้"],
    baseline: {
      name: "PvP · ชุดร่าง",
      level,
      captured: "",
      panel: [],
      build: {
        job: 1513,
        gear: [],
        shadow: [],
        skills: {},
        buffs: [],
        pet: null,
        spirit: { id: "spooky-lamp", stars: OWNER_SPOOKY_STARS },
      },
    },
  };
}
export function catalogForPreset(
  c: Catalog,
  snapshot: PresetSnapshot,
): Catalog {
  return { ...c, baseline: snapshot.baseline, projection: snapshot.projection };
}
export function defaultTarget(c: Catalog, id: PresetId): string {
  const name =
    id === "Medium"
      ? "Doppelganger:160"
      : id === "Small"
        ? "Mistress:160"
        : "Phreeoni:160";
  return c.targets.find((t) => t.id === name)?.id ?? c.targets[0]?.id ?? "";
}
export function normalizeSaved(rows: SavedBuild[]): SavedBuild[] {
  return rows
    .filter(
      (s) => s && typeof s.name === "string" && Array.isArray(s.build?.gear),
    )
    .map((s) => ({
      ...s,
      presetId: s.presetId ?? "Large",
      build: withSpirit(s.build),
    }));
}

// Presentation conversion only. Stat/damage math stays in equipment-stats/API.
export interface RawPreset {
  size: string;
  name: string;
  characterUid?: string | number;
  timestampUtc: string;
  level?: number;
  job?: number;
  temporaryBuffsAbsentDeclaredByUser?: boolean;
  stats: {
    id: number;
    key: string;
    name?: { en?: string; th?: string };
    value: number;
    percentage?: boolean;
  }[];
  gear: {
    slot: number;
    id: number;
    refine?: number;
    upgrade?: number;
    cards?: { id: number }[];
    extraCards?: { id: number }[];
    enchant?: {
      enchantmentId: number[];
      enchantmentLib: number[];
      enchantmentLevel: number[];
    };
  }[];
  skills?: { id: number; level: number }[];
  shadow?: { derivedNodes?: { additionId: number; derivedLevel: number }[] };
  runes?: {
    attributes?: { attrId: number; rawValue?: number }[];
    part?: number;
    static_id?: number;
    level?: number;
    deputyAttributeIds?: number[];
    labels?: number[];
    light?: boolean;
  }[];
  enchantAwakeningReview?: { highestEligibleTier?: { tier: number } };
}
export type EnchantEntry = { id: number; libraryId: number; attrId: number };
const slots: Record<number, string> = {
  0: "weapon",
  1: "offhand",
  2: "armor",
  3: "cloak",
  4: "shoes",
  5: "acc1",
  6: "acc2",
  7: "head",
  8: "face",
  9: "mouth",
  10: "back",
  12: "outfit",
  13: "talisman",
};
export function convertPreset(
  raw: RawPreset,
  c: Pick<Catalog, "items" | "projection">,
  entries: EnchantEntry[],
): PresetSnapshot {
  if (
    !["Large", "Medium", "Small"].includes(raw.size) ||
    !raw.timestampUtc ||
    !Number.isFinite(Date.parse(raw.timestampUtc)) ||
    !raw.stats?.length ||
    !Array.isArray(raw.gear)
  )
    throw Error("ข้อมูลชุดที่อ่านยังไม่ครบหรือไม่ตรงรูปแบบ");
  const notes: string[] = [];
  const gear = raw.gear.map((g) => {
    const item = c.items.find((i) => i.id === g.id);
    if (!slots[g.slot] || !item)
      throw Error(
        `ยังแสดงอุปกรณ์ช่อง ${g.slot} / ID ${g.id} ไม่ได้ จึงยังไม่แทนฐาน`,
      );
    const cards = [...(g.cards ?? []), ...(g.extraCards ?? [])];
    return {
      slot: slots[g.slot],
      itemId: g.id,
      refine: g.refine ?? 0,
      upgrade: g.upgrade ?? 0,
      extraHoles: Math.max(0, cards.length - item.maxHoles),
      cards: cards.map((x) => ({ id: x.id, star: 0 })),
      enchants: (g.enchant?.enchantmentId ?? []).map((id, row) => {
        const e = entries.find((e) => e.id === id);
        if (!e && id) throw Error(`ไม่มีนิยาม Enchant ${id} จึงยังไม่แทนฐาน`);
        return {
          row,
          libraryId: e?.libraryId ?? g.enchant!.enchantmentLib[row],
          propertyId: e?.attrId ?? 0,
          level: g.enchant!.enchantmentLevel[row],
        };
      }),
    };
  });
  if (new Set(gear.map((g) => g.slot)).size !== gear.length)
    throw Error("ข้อมูลมีช่องอุปกรณ์ซ้ำ");
  const panel = raw.stats.map((s) => ({
    id: s.id,
    name: s.name?.en || s.name?.th || s.key,
    value: s.value,
    percentage: !!s.percentage,
  }));
  if (panel.some((s) => !Number.isFinite(s.value)))
    throw Error("สเตทที่อ่านมีค่าที่ไม่ใช่ตัวเลข");
  const build: BuildInput = {
    job: raw.job ?? 1513,
    baseStats: Object.fromEntries(panel.map((s) => [s.name, s.value])),
    gear,
    shadow: (raw.shadow?.derivedNodes ?? []).map((s) => ({
      id: s.additionId,
      level: s.derivedLevel,
    })),
    skills: Object.fromEntries((raw.skills ?? []).map((s) => [s.id, s.level])),
    buffs: [],
    pet: null,
    spirit: { id: "spooky-lamp", stars: OWNER_SPOOKY_STARS },
  };
  // Divinity pieces without their uid (privacy); stats come from the catalog.
  const runes = raw.runes ?? [];
  if (runes.length && runes.every((r) => r.part && r.static_id && r.level != null))
    build.divinity = runes
      .map((r) => ({
        part: r.part!,
        typeId: r.static_id!,
        level: r.level!,
        deputyIds: r.deputyAttributeIds ?? [],
        labels: r.labels ?? [],
        light: !!r.light,
      }))
      .sort((a, b) => a.part - b.part);
  const projection = c.projection && {
    ...c.projection,
    intBucket:
      1 +
      (raw.runes ?? [])
        .flatMap((r) => r.attributes ?? [])
        .filter((a) => a.attrId === 308)
        .reduce((n, a) => n + (a.rawValue ?? 0), 0),
    enchantTier: raw.enchantAwakeningReview?.highestEligibleTier?.tier ?? 0,
    size: raw.size,
    source: `${c.projection.source} · extrapolated to ${raw.name} ${raw.timestampUtc}; approx`,
  };
  notes.push(
    "ส่วนต่างจากการสลับของยังเป็น approx; ดาวการ์ดใช้ค่าตั้งต้น 0 ตามตัวอ่านเดิม",
  );
  return {
    id: raw.size as PresetId,
    baseline: {
      name: raw.name,
      level: raw.level ?? 160,
      captured: raw.timestampUtc,
      build,
      panel,
    },
    projection,
    notes,
  };
}
