import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import type { CharacterReview } from "./character-profile";
import type { Catalog, Target } from "./types";
import type { DivinityCatalog } from "./divinity-comparison";
import {
  originalEnchants,
  defaultEnchantOptions,
  type EnchantCatalog,
} from "./workbench-enchant";
import { emptyTrialChanges, type WorkbenchSettings } from "./large-workbench";
import { suggestWorkbenchEnchants } from "./workbench-enchant-suggestions";
const data = (s: string) =>
  JSON.parse(readFileSync(s === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${s}.json`, "utf8"));
it("compares legal same-city, same-level single-line alternatives without changing the real profile", async () => {
  const profile = data("local-character") as CharacterReview,
    preset = profile.presets.find((p) => p.size === "Large")!,
    enchants = data("workbench-enchants") as EnchantCatalog,
    divinity = data("divinity-catalog") as DivinityCatalog;
  const catalog: Catalog = {
    equipment: data("equipment"),
    cards: data("cards"),
    skills: data("skills"),
    targets: data("monsters").map((t: Target) => ({
      ...t,
      id: `${t.name}:${t.level}`,
    })),
    enchants: data("enchants"),
    elements: data("elements"),
    audit: data("legacy-audit"),
    meta: data("meta"),
    mechanics: data("skill-mechanics"),
  };
  const settings: WorkbenchSettings = {
    targetId: "Phreeoni:160",
    element: "Neutral",
    attackRate: 5,
    falconChance: 30,
    natureChance: 36,
    wolfChance: 20.75,
    natureEnabled: true,
    wolfEnabled: true,
    shadowEnabled: true,
    natureCooldown: 2.7,
    natureWeights: [1, 1, 1],
    aceStacks: 3,
    trueSight: false,
    array: false,
    buffsBoth: true,
  };
  const original = JSON.stringify(profile),
    picks = originalEnchants(preset);
  const r = await suggestWorkbenchEnchants(
    profile,
    preset,
    catalog,
    divinity,
    enchants,
    [...preset.runes].sort((a, b) => a.slot! - b.slot!),
    emptyTrialChanges(),
    picks,
    defaultEnchantOptions(preset),
    settings,
  );
  expect(r.tried).toBeGreaterThan(0);
  expect(r.suggestions.length).toBeGreaterThan(0);
  expect(r.suggestions.length).toBeLessThanOrEqual(5);
  for (const s of r.suggestions) {
    expect(s.diff).toBeGreaterThan(0);
    expect(enchants.entries.find((e) => e.id === s.oldId)?.libraryId).toBe(
      enchants.entries.find((e) => e.id === s.newId)?.libraryId,
    );
    let changed = 0;
    for (let i = 0; i < picks.length; i++)
      for (let j = 0; j < 3; j++) {
        const a = picks[i].lines[j],
          b = s.picks[i].lines[j];
        expect(b.level).toBe(a.level);
        if (a.id !== b.id) changed++;
      }
    expect(changed).toBe(1);
  }
  expect(JSON.stringify(profile)).toBe(original);
}, 20000);
