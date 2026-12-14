import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { defaultBuild } from "./model";
import {
  availableWorkbenchEffects,
  applyWorkbenchEffects,
  appendFaceworm,
} from "./workbench-effects";
import type { CharacterReview } from "./character-profile";
import type { Catalog } from "./types";
import type { DivinityCatalog } from "./divinity-comparison";
import { effectRule } from "./effect-rules";
const data = (s: string) =>
  JSON.parse(readFileSync(s === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${s}.json`, "utf8"));
const fixture = () => {
  const profile = data("local-character") as CharacterReview,
    preset = profile.presets.find((p) => p.size === "Large")!,
    catalog = { equipment: data("equipment"), cards: data("cards") } as Catalog,
    divinity = data("divinity-catalog") as DivinityCatalog;
  return { preset, catalog, divinity };
};
describe("actual-loadout active effect windows", () => {
  it("requires complete actual card sets and never adds static panel stats twice", () => {
    const f = fixture(),
      b = defaultBuild(),
      source = JSON.stringify(b),
      a = availableWorkbenchEffects(b, f.preset, f.catalog);
    expect(a.find((x) => x.rule.id === "tiger")?.complete).toBe(true);
    expect(a.find((x) => x.rule.id === "faceworm")?.complete).toBe(true);
    expect(a.find((x) => x.rule.id === "ultraman")?.complete).toBe(false);
    const out = applyWorkbenchEffects(
      b,
      f.preset,
      f.catalog,
      f.preset.runes,
      f.divinity,
      ["tiger", "ultraman"],
    );
    expect(out.build.stats.critDamage - b.stats.critDamage).toBe(200);
    expect(out.multiplier).toBe(1);
    expect(out.notes.join()).toContain("ไม่ได้สวม");
    expect(JSON.stringify(b)).toBe(source);
  });
  it("Faceworm contributes only from ordinary Neutral critical damage", () => {
    const row = {
        id: "normal",
        label: "normal",
        hit: 100,
        count: 50,
        damage: 5000,
        formula: "",
      },
      precision = { ...row, id: "precision", damage: 9000 };
    const a = {
      rows: [row, precision],
      total: 14000,
      natureAttempts: 0,
      natureCasts: 0,
    };
    const b = appendFaceworm(a, 0.21, "Neutral");
    expect(b.total).toBe(15050);
    expect(b.rows.at(-1)?.damage).toBe(1050);
    expect(a.rows).toHaveLength(2);
    expect(appendFaceworm(a, 0.21, "Holy")).toBe(a);
  });
  it("does not activate light from a rune whose light flag is false", () => {
    const f = fixture(),
      b = defaultBuild();
    b.targetId = "t";
    f.catalog.targets = [{ id: "t", element: "Neutral" }] as Catalog["targets"];
    const runes = f.preset.runes.map((r) => ({ ...r, light: false }));
    const out = applyWorkbenchEffects(
      b,
      f.preset,
      f.catalog,
      runes,
      f.divinity,
      ["scythe-light"],
    );
    expect(out.build.stats.finalDamageBonus).toBe(b.stats.finalDamageBonus);
    expect(out.notes.join()).toContain("ไม่มีแสง");
  });
  it("uses all ten projected enhancements, including a non-arrow/non-Neutral maximum", () => {
    const f = fixture(),
      b = defaultBuild();
    b.targetId = "t";
    b.attackElement = "Neutral";
    b.stats.neutralEnhance = b.stats.elementEnhance = 100;
    f.catalog.targets = [{ id: "t", element: "Holy" }] as Catalog["targets"];
    const vector = [100, 20, 20, 20, 20, 20, 200, 20, 20, 20];
    const out = applyWorkbenchEffects(
      b,
      f.preset,
      f.catalog,
      f.preset.runes,
      f.divinity,
      ["scythe-light"],
      vector,
    );
    expect(out.build.stats.finalDamageBonus - b.stats.finalDamageBonus).toBe(
      84,
    );
    expect(out.build.stats.bonusRace).toBe(b.stats.bonusRace);
    expect(vector[6]).toBe(200);
  });
  it("resolves active stat windows before Scythe, independent of checkbox order", () => {
    const f = fixture(),
      b = defaultBuild();
    b.targetId = "t";
    b.attackElement = "Neutral";
    b.stats.neutralEnhance = b.stats.elementEnhance = 100;
    f.catalog.targets = [{ id: "t", element: "Neutral" }] as Catalog["targets"];
    expect(
      availableWorkbenchEffects(b, f.preset, f.catalog).find(
        (x) => x.rule.id === "mystic",
      )?.complete,
    ).toBe(true);
    const vector = [100, 20, 20, 20, 20, 20, 110, 20, 20, 20];
    const run = (ids: string[]) =>
      applyWorkbenchEffects(
        b,
        f.preset,
        f.catalog,
        f.preset.runes,
        f.divinity,
        ids,
        vector,
      );
    const a = run(["scythe-light", "mystic"]),
      c = run(["mystic", "scythe-light"]);
    expect(a).toEqual(c);
    expect(a.build.stats.finalDamageBonus - b.stats.finalDamageBonus).toBe(84);
    expect(
      run(["scythe-light"]).build.stats.finalDamageBonus -
        b.stats.finalDamageBonus,
    ).toBe(28);
    expect(a.notes.join()).toContain("ไม่เฉลี่ย uptime");
  });
  it("refuses to guess when a highest-element tie could change Scythe's bonus", () => {
    const f = fixture(),
      b = defaultBuild();
    b.targetId = "t";
    b.attackElement = "Neutral";
    b.stats.neutralEnhance = b.stats.elementEnhance = 100;
    f.catalog.targets = [{ id: "t", element: "Holy" }] as Catalog["targets"];
    const vector = [100, 20, 20, 20, 20, 20, 100, 20, 20, 20];
    expect(() =>
      applyWorkbenchEffects(
        b,
        f.preset,
        f.catalog,
        f.preset.runes,
        f.divinity,
        ["scythe-light"],
        vector,
      ),
    ).toThrow("เท่ากัน");
    f.catalog.targets[0].element = "Fire";
    const out = applyWorkbenchEffects(
      b,
      f.preset,
      f.catalog,
      f.preset.runes,
      f.divinity,
      ["scythe-light"],
      vector,
    );
    expect(out.build.stats.finalDamageBonus - b.stats.finalDamageBonus).toBe(
      28,
    );
    expect(() =>
      applyWorkbenchEffects(
        b,
        f.preset,
        f.catalog,
        f.preset.runes,
        f.divinity,
        ["scythe-light"],
        [1],
      ),
    ).toThrow("ครบ10");
  });
  it("retains Tenma's Shadow buff for Scythe even with Neutral arrows and never guesses a Tenma tie", () => {
    const f = fixture(),
      b = defaultBuild();
    b.targetId = "t";
    b.attackElement = "Neutral";
    b.stats.neutralEnhance = b.stats.elementEnhance = 100;
    f.catalog.targets = [{ id: "t", element: "Shadow" }] as Catalog["targets"];
    // Synthetic complete card set to isolate the conditional element branch.
    for (const member of effectRule("tenma").members!)
      for (let i = 0; i < member.count; i++)
        f.preset.gear[0].cards.push({
          id: member.id,
          name: null,
          catalogFound: true,
        });
    expect(
      availableWorkbenchEffects(b, f.preset, f.catalog).find(
        (x) => x.rule.id === "tenma",
      )?.complete,
    ).toBe(true);
    const vector = [100, 20, 20, 20, 20, 20, 210, 200, 20, 20];
    const run = (ids: string[]) =>
      applyWorkbenchEffects(
        b,
        f.preset,
        f.catalog,
        f.preset.runes,
        f.divinity,
        ids,
        vector,
      );
    expect(run(["tenma", "scythe-light"])).toEqual(
      run(["scythe-light", "tenma"]),
    );
    expect(
      run(["tenma", "scythe-light"]).build.stats.finalDamageBonus -
        b.stats.finalDamageBonus,
    ).toBe(84);
    expect(
      run(["scythe-light"]).build.stats.finalDamageBonus -
        b.stats.finalDamageBonus,
    ).toBe(28);
    vector[7] = 100;
    expect(() => run(["tenma"])).toThrow("ไม่มีหลักฐานเลือกธาตุ");
  });
});
