import type { Localized } from "../core/types";

interface RawAttribute {
  nameLocalized: Localized;
  ifPercentage: number;
}
/** public/data/attributes.json is keyed by property id. */
export function attributeMap(rows: Record<string, RawAttribute>) {
  return new Map(
    Object.entries(rows).map(([id, a]) => [
      +id,
      { name: a.nameLocalized, percentage: !!a.ifPercentage },
    ]),
  );
}
