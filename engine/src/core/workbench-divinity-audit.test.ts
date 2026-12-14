import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("pins every Divinity review entry to the unchanged catalog and records exclusions rather than invented global bonuses", () => {
  const bytes = readFileSync("../data/divinity-catalog.json");
  const source = JSON.parse(bytes.toString("utf8"));
  const review = JSON.parse(
    readFileSync("research/divinity-effect-audit-20261017.json", "utf8"),
  );
  expect(review.catalogSha256).toBe(
    createHash("sha256").update(bytes).digest("hex"),
  );
  expect(review.sourceHashesVerified).toHaveLength(23);
  for (const key of ["labels", "suits", "lights"])
    expect(review[key].map((r: { id: number }) => r.id)).toEqual(
      source[key].map((r: { id: number }) => r.id),
    );
  expect(
    review.labels.flatMap((r: { levels: unknown[] }) => r.levels),
  ).toHaveLength(216);
  for (const label of review.labels) {
    const raw = source.labels.find((l: { id: number }) => l.id === label.id);
    expect(label.levels.map((l: { skillId: number }) => l.skillId)).toEqual(
      raw.levels.map((l: { skillId: number }) => l.skillId),
    );
    expect(label.calculation).toContain("ไม่เพิ่มตัวคูณดาเมจทั่วไป");
  }
  expect(
    review.labels
      .filter(
        (l: { classification: string }) =>
          l.classification === "conditional-outgoing",
      )
      .map((l: { id: number }) => l.id),
  ).toEqual([202, 605, 606]);
  expect(
    review.lights
      .filter((l: { supported: boolean }) => l.supported)
      .map((l: { id: number }) => l.id),
  ).toEqual([8]);
  expect(
    review.lights
      .filter(
        (l: { ownedUnlockedUids: unknown[] }) => l.ownedUnlockedUids.length,
      )
      .map((l: { id: number }) => l.id),
  ).toEqual([8]);
  expect(review.workbookSearch.sheetsRead).toBe(20);
  expect(review.workbookSearch.literalNameMatches["Mitigation Tablet"]).toEqual(
    [],
  );
  expect(
    source.lights.find((l: { id: number }) => l.id === 8).activeTooltip.en,
  ).toContain("5% extra damage to all monster races");
});
