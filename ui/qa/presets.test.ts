import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  catalogForPreset,
  convertPreset,
  draftPvP,
  migrateSpookySession,
  normalizeSaved,
  spiritStars,
  withSpirit,
} from "../src/presets";
import { validateStaged } from "../src/SyncReview";
import { engineBridge } from "../src/engine-bridge";
import type { Catalog } from "../src/types";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) =>
  JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
let c: Catalog;
beforeAll(async () => {
  vi.stubGlobal("fetch", async (url: string) => ({
    ok: true,
    // /data/x.json and /preview-catalog.json both live in the shared sniper-lab/data folder.
    json: async () => read(`../data/${url.replace(/^\//, "").replace(/^data\//, "")}`),
  }));
  c = await engineBridge.loadCatalog();
});
describe("preset and spirit boundaries", () => {
  it("loads independent captured panels for all three sizes, never relabels Large as another size", () => {
    expect(c.presets?.length).toBe(3);
    const dex = new Set<number>();
    for (const p of c.presets!) {
      const scoped = catalogForPreset(c, p),
        before = JSON.stringify(p);
      const stats = engineBridge.resolveStats(
        withSpirit(p.baseline.build),
        scoped,
      );
      expect(stats.panel.DEX).toBeCloseTo(p.baseline.build.baseStats!.DEX, 8);
      expect(stats.panel["P.ATK"]).toBeCloseTo(
        p.baseline.build.baseStats!["P.ATK"],
        8,
      );
      dex.add(stats.panel.DEX);
      expect(JSON.stringify(p)).toBe(before);
    }
    expect(dex.size).toBe(3);
    expect(
      c
        .presets!.find((p) => p.id === "Small")!
        .baseline.build.gear.some((g) => g.slot === "back"),
    ).toBe(true);
  });
  it("only exposes allowlisted MVP/MINI targets from the actual engine catalog", () => {
    expect(c.targets.length).toBeGreaterThan(20);
    expect(c.targets.every((t) => t.kind === "MVP" || t.kind === "MINI")).toBe(
      true,
    );
    expect(c.targets.some((t) => /dummy|poring/i.test(t.name))).toBe(false);
  });
  it("creates a genuinely empty PvP draft without a captured PvE panel or projection", () => {
    const p = draftPvP();
    expect(p.baseline.build.gear).toEqual([]);
    expect(p.baseline.build.baseStats).toBeUndefined();
    expect(p.projection).toBeUndefined();
    expect(p.baseline.captured).toBe("");
  });
  it("migrates older saved builds to Large with the owner's star 5 without mutating their stored data", () => {
    const old = { name: "Old trial", build: structuredClone(c.baseline.build) };
    delete old.build.spirit;
    const before = JSON.stringify(old),
      [migrated] = normalizeSaved([old]);
    expect(migrated.presetId).toBe("Large");
    expect(spiritStars(migrated.build)).toBe(5);
    expect(JSON.stringify(old)).toBe(before);
    expect(JSON.parse(JSON.stringify(migrated)).build.spirit.stars).toBe(5);
  });
  it("moves a saved browser session from the old ★4 default to ★5 once", () => {
    const four = structuredClone(c.baseline.build);
    four.spirit = { id: "spooky-lamp", stars: 4 };
    const session = migrateSpookySession({
      snapshots: [{ id: "Large" as const, baseline: { ...c.baseline, build: structuredClone(four) }, notes: [] }],
      drafts: { Large: { build: structuredClone(four) } },
    });
    expect(session.spookyStars).toBe(5);
    expect(session.snapshots![0].baseline.build.spirit!.stars).toBe(5);
    expect(session.drafts!.Large!.build!.spirit!.stars).toBe(5);
    // A ★4 picked after the move stays ★4.
    session.drafts!.Large!.build!.spirit!.stars = 4;
    expect(migrateSpookySession(session).drafts!.Large!.build!.spirit!.stars).toBe(4);
  });
  it("retains selected star 5 and models it on the engine timeline, labelled approx", () => {
    const b = withSpirit(c.baseline.build);
    b.buffs = ["spooky"];
    b.spirit!.stars = 5;
    const output = engineBridge.simulate(
      b,
      { targetId: "Phreeoni:160" },
      { seconds: 60, stacks: "timeline" },
      c,
    );
    // 22 Oct: ★5 = +40% for 24 s every 40 s (tooltip + owner). 24 Oct (SP1/SP2): Elegy has
    // PvE damage, 6 ticks per cast, calibrated and so approx.
    const spooky = output.buffs?.find((x) => x.id === "spooky-lamp");
    expect(spooky?.label).toBe("Spooky Lamp ★5");
    expect(spooky?.verified).toBe("approx");
    expect(spooky?.effect).toContain("Elegy");
    const elegy = output.sources.find((x) => x.id === "spirit:elegy");
    expect(elegy?.hits).toBe(12);
    expect(elegy?.label).toContain("ประมาณ");
    expect(elegy?.verified).toBe("approx");
    expect(output.warnings.some((w) => w.startsWith("approx") && w.includes("Spooky"))).toBe(true);
    expect(JSON.parse(JSON.stringify(b)).spirit.stars).toBe(5);
    expect(c.baseline.build.spirit!.stars).toBe(5);
  });
  it("Improve/Array are calculated but always labelled approx", () => {
    const b = withSpirit(c.baseline.build);
    b.buffs = ["improve", "array"];
    const s = engineBridge.resolveStats(b, c);
    expect(s.verified).toBe("approx");
    expect(s.unsupported.some((w) => w.startsWith("approx") && w.includes("Improve"))).toBe(true);
    const r = engineBridge.simulate(b, { targetId: "Phreeoni:160" }, { seconds: 60, stacks: "timeline" }, c);
    const ids = r.buffs?.map((x) => x.id) ?? [];
    expect(ids.slice(0, 2)).toEqual(["improve-concentration", "elemental-arrow-array"]);
    // 25 Oct: in-combat gear effects of the captured Large preset follow (defaults from the gear).
    expect(ids.slice(2).every((id) => id.startsWith("combat:"))).toBe(true);
    expect(ids).toContain("combat:tender");
    expect(r.sources.every((x) => x.verified !== "exact")).toBe(true);
  });
  it("rejects a staged capture with a different character, preset name, or missing buff declaration", () => {
    const raw = read("../data/local-character.json");
    expect(validateStaged(raw, "Large", c).size).toBe("Large");
    expect(() =>
      validateStaged({ ...raw, characterUid: "other" }, "Large", c),
    ).toThrow(/ตัวละคร/);
    const changed = structuredClone(raw);
    changed.presets.find((p: any) => p.size === "Large").name = "Farm";
    expect(() => validateStaged(changed, "Large", c)).toThrow(/ชื่อชุด/);
    const buffed = structuredClone(raw);
    buffed.presets.find(
      (p: any) => p.size === "Large",
    ).temporaryBuffsAbsentDeclaredByUser = false;
    expect(() => validateStaged(buffed, "Large", c)).toThrow(/คำยืนยัน/);
  });
  it("staged mapping preserves captured gear and panel, fails closed on unknown enchant definitions", () => {
    const raw = read("../data/local-character.json").presets.find(
      (p: any) => p.size === "Small",
    );
    const entries = read("../data/workbench-enchants.json").entries;
    const before = JSON.stringify(raw),
      next = convertPreset(raw, c, entries);
    expect(next.baseline.build.gear.length).toBe(raw.gear.length);
    expect(next.baseline.build.baseStats!.DEX).toBe(
      c.presets!.find((p) => p.id === "Small")!.baseline.build.baseStats!.DEX,
    );
    const changed = structuredClone(raw);
    changed.gear[0].enchant.enchantmentId[0] = 99999999;
    expect(() => convertPreset(changed, c, entries)).toThrow(
      /ไม่มีนิยาม Enchant/,
    );
    expect(JSON.stringify(raw)).toBe(before);
  });
});
