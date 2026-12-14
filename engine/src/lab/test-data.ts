// Node-side loader for tests: the same JSON the browser fetches.
import { readFileSync } from "node:fs";
import type { Catalog, GameCard, Target } from "../core/types";
import { validateCharacterReview } from "../core/character-profile";
import type { LabData } from "./engine";
import { attributeMap } from "./attributes";

const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
let cached: LabData | null = null;
export function loadTestData(): LabData {
  if (cached) return cached;
  // Regression tests run on the frozen 14 Oct baseline (v7 evidence); the live,
  // synced baseline is checked separately in live-baseline.test.ts.
  const d = (n: string) => json(n === "local-character" ? "research/fixtures/local-character-20261014.json" : `../data/${n}.json`);
  const catalog: Catalog = {
    equipment: d("equipment"),
    cards: d("cards"),
    skills: d("skills"),
    targets: d("monsters").map((t: Target) => ({ ...t, id: `${t.name}:${t.level}` })),
    enchants: d("enchants"),
    elements: d("elements"),
    audit: d("legacy-audit"),
    meta: d("meta"),
    mechanics: d("skill-mechanics"),
  };
  cached = {
    profile: validateCharacterReview(d("local-character")),
    divinity: d("divinity-catalog"),
    enchants: d("workbench-enchants"),
    catalog,
    cards: new Map(catalog.cards.map((c: GameCard) => [c.id, c])),
    attributes: attributeMap(d("attributes")),
  };
  return cached;
}
