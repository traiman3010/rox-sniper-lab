import type { Catalog, Target } from "./types";
export async function loadCatalog(): Promise<Catalog> {
  const names = [
    "equipment",
    "cards",
    "skills",
    "monsters",
    "enchants",
    "elements",
    "legacy-audit",
    "meta",
    "skill-mechanics",
  ];
  const rows = await Promise.all(
    names.map(async (n) => {
      const r = await fetch(`${import.meta.env.BASE_URL}data/${n}.json`);
      if (!r.ok) throw Error(`โหลด ${n} ไม่สำเร็จ`);
      return r.json();
    }),
  );
  return {
    equipment: rows[0],
    cards: rows[1],
    skills: rows[2],
    targets: rows[3].map((t: Target) => ({ ...t, id: `${t.name}:${t.level}` })),
    enchants: rows[4],
    elements: rows[5],
    audit: rows[6],
    meta: rows[7],
    mechanics: rows[8],
  };
}
