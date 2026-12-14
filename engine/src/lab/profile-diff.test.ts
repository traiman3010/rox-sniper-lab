import { describe, expect, it } from "vitest";
import { profileDiff } from "./profile-diff";
import { loadTestData } from "./test-data";

const { profile } = loadTestData();
describe("profile diff", () => {
  it("same profile → no lines", () => {
    expect(profileDiff(profile, structuredClone(profile), "Large").lines).toEqual([]);
  });
  it("reports stat, refine, card and Divinity changes of the selected preset only", () => {
    const next = structuredClone(profile);
    const p = next.presets.find((x) => x.size === "Large")!;
    p.stats.find((s) => s.id === 5)!.value += 100;
    p.gear[0].refine = 12;
    p.gear[0].cards[0] = { ...p.gear[0].cards[0], id: 1, name: { en: "X", th: "X" } };
    p.runes[0] = { ...p.runes[0], uid: "999", level: 8 };
    const d = profileDiff(profile, next, "Large");
    expect(d.lines.map((l) => l.group).sort()).toEqual(["Divinity", "การ์ด", "สแตท", "อุปกรณ์"]);
    expect(d.otherPresetsChanged).toEqual([]);
  });
});
