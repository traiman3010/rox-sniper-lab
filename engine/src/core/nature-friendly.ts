/** Player-described behaviour, separate from recovered client constants. */
export const natureFriendlyPlayerObservation = {
  source: "user-described-game-behaviour" as const,
  reportedDate: "2026-10-15",
  parentCondition: "after-failed-falconry" as const,
  selection: "one-ready-child-per-success" as const,
  cooldownScope: "selected-child-only" as const,
  children: [1510123, 1511121, 1513001],
  selectionWeights: null,
  confirmedCooldownSeconds: null,
  allChildrenUnavailableBehaviour: null,
  nativeOrServerVerified: false as const,
};
