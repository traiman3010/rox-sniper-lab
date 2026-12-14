// Measured damage model from the training-ground runs of 2026-10-20/21.
// Spec: claude/training/LAB-FIXES.md. Every constant here cites the run that
// fixed it; anything not covered by a run is labelled "approx"/"unverified".

export const HIT_CAP = 12_499_999_744; // Warg Bite bleed tick cap only (H1/DS1/DS3); L1 showed no cap on other hits
export const ACTIVE_NONCRIT = 1.116; // DS1/DS2/FS1 active casts (non-crit)
export const MARK_PER_STACK = 0.08; // FS1/P1: x1.40 at 5 stacks
export const MARK_MAX = 5;
export const MARK_SECONDS = 10;
export const HAWK_ACTIVE = 1.3; // Hawk Mastery "when used actively"
export const HAWK_ACTIVE_SHARE = 0.85; // share of active casts that receive it
export const BOOMERANG_PER_HIT = 1.3; // H1: each Boomerang hit = FA hit x1.30
export const WOLF_B_RATIO = 1.0196; // Warg Bite vs Prowling Wolf hit
export const ACE_TIERS: [number, number][] = [
  [1.2, 0.15],
  [1.25, 0.25],
  [1.3, 0.6], // ~60% of beast hits at x1.30
];
export const DEFAULT_ATTACK_RATE = 3.38; // 3.3-3.46/s at ASPD 1691, Final ASPD 105%
export const PRECISION_RATE = 0.84; // attack rate while Precision is active (L4: 84 attacks in the Precision windows)
export const DS_CADENCE = 3.25; // active Double Strafe under auto (s)
export const FS_CADENCE = 20.5; // active Focused Shot (s)
export const FA_COOLDOWN = 40; // active Falcon Assault (s)
export const OWL_INTERVAL = 8; // B1: one Owl's Eye hit per 8 s
export const NATURE_RATE = 0.53; // Blitz+FA procs per second
export const NATURE_RATE_ACE = 0.71; // ... with Ace Tamer learned
export const FALCONRY_PER_NORMAL = 0.408; // C2 totals: 94.3 birds / 231 normals
export const PROWLING_CHANCE = 0.02; // Prowling Wolf tooltip
export const BLEED_CHANCE = 0.5; // Warg Bite tooltip
export const BLEED_TICKS = 4;
export const BLEED_PCT = 0.025;

export type TargetSize = "Small" | "Medium" | "Large";

/** Inputs to the hit formulas: panel values as fractions (3.9 = 390%). */
export interface HitPanel {
  patk: number;
  /** M.ATK (only Elegy's Adaptive ATK uses it). */
  matk?: number;
  pdmg: number;
  critDmg: number;
  finalPdmg: number;
  enhance: number; // Neutral Enhance (or the arrow element's enhance)
  dex: number;
  int: number;
  finalDmg: number;
  /** Bonus vs the target's attribute, race and size. */
  attr: number;
  race: number;
  size: number;
}

export interface HitTarget {
  size: TargetSize;
  finalPdmgRed: number;
  /** Attack-element counter vs target element (1 = neutral). */
  counter: number;
}

/** Final P.DMG vs target reduction (D1): 1+net, or 1/(1-net) when negative. */
export function finalPdmgFactor(bonus: number, reduction: number) {
  const net = bonus - reduction;
  return net >= 0 ? 1 + net : 1 / (1 - net);
}

function groups(p: HitPanel, t: HitTarget) {
  return (
    finalPdmgFactor(p.finalPdmg, t.finalPdmgRed) *
    (t.counter + p.enhance) *
    (1 + p.attr) *
    (1 + p.race) *
    (1 + p.finalDmg)
  );
}

/** M_normal: player arrows use 0.75+Size% against Large (B0). */
export function mNormal(p: HitPanel, t: HitTarget) {
  return groups(p, t) * ((t.size === "Large" ? 0.75 : 1) + p.size);
}
/** M_beast: falcon and warg always use 1+Size%. */
export function mBeast(p: HitPanel, t: HitTarget) {
  return groups(p, t) * (1 + p.size);
}

const cap = (n: number) => Math.floor(n);

/** Crit packet: floor(CritDMG x raw + arrows x P.DMG) x M. */
export function critHit(raw: number, p: HitPanel, m: number, arrows = 1, mult = 1) {
  return cap(Math.floor(p.critDmg * raw + arrows * p.pdmg) * m * mult);
}
/** Active skill packet (non-crit): floor(1.116 x raw + arrows x P.DMG) x M. */
export function activeHit(raw: number, p: HitPanel, m: number, arrows: number, mult = 1) {
  return cap(Math.floor(ACTIVE_NONCRIT * raw + arrows * p.pdmg) * m * mult);
}

/** Falcon base B (Hawk Mastery, DEX > INT). Tooltip swaps DEX/INT otherwise. */
export function falconBase(dex: number, int: number) {
  const steelCrow = 80 + 2 * Math.max(dex, int);
  return dex > int
    ? steelCrow + Math.floor(dex / 8) ** 1.8 + 2 * int
    : steelCrow + Math.floor(int / 8) ** 1.8 + 2 * dex;
}

export interface HitTable {
  normal: number;
  owl: number;
  precision: number;
  dsActive: number;
  fsActive: number;
  dsShadow: number;
  fsShadow: number;
  bird: number;
  blitzHit: number;
  faHit: number;
  boomerangHit: number;
  wolfA: number;
  wolfB: number;
}

export interface HitLevels {
  owl: number;
  precision: number; // coefficient %, e.g. 240 at Lv10
  ds: { coef: number; flat: number }; // active DS level factors (%, flat)
  fs: { coef: number; flat: number };
  dsShadow: { coef: number; flat: number };
  fsShadow: { coef: number; flat: number };
  prowling: number; // coefficient %, 750 at Lv10
}

/** Per-hit damage of every source with no Ace and no Hawk active bonus.
 * `mark` (Focused Shot) multiplies player sources inside the final floor. */
export function hitTable(p: HitPanel, t: HitTarget, lv: HitLevels, mark = 1): HitTable {
  const mn = mNormal(p, t) * mark,
    mb = mBeast(p, t);
  const B = falconBase(p.dex, p.int);
  const pct = (c: number) => Math.floor((p.patk * c) / 100);
  const skill = (s: { coef: number; flat: number }) => (p.patk * s.coef) / 100 + s.flat;
  const faHit = critHit(8 * B, p, mb);
  return {
    normal: critHit(p.patk, p, mn),
    owl: critHit(pct(lv.owl), p, mn),
    precision: critHit(pct(lv.precision), p, mn),
    dsActive: activeHit(skill(lv.ds), p, mn, 2),
    fsActive: activeHit(skill(lv.fs), p, mn, 1),
    dsShadow: critHit(skill(lv.dsShadow), p, mn, 2),
    fsShadow: critHit(skill(lv.fsShadow), p, mn, 1),
    bird: critHit(2 * B, p, mb),
    blitzHit: critHit(4 * B, p, mb),
    faHit,
    boomerangHit: cap(faHit * BOOMERANG_PER_HIT),
    wolfA: critHit(pct(lv.prowling), p, mb),
    wolfB: cap(critHit(pct(lv.prowling), p, mb) * WOLF_B_RATIO),
  };
}

/** Focused Shot mark factor. TS1-bar-asis (23 Oct): the mark adds into the same
 * bucket as True Sight's +20%, i.e. 1 + 0.20·[TS] + 0.08·stacks, not ×1.20 × ×1.40.
 * `shared` is the part of that bucket already applied in M (dmgMult), so the
 * returned factor is (1 + shared + 0.08·stacks) / (1 + shared). */
export const markMultiplier = (stacks: number, shared = 0) =>
  (1 + shared + MARK_PER_STACK * Math.min(MARK_MAX, Math.max(0, stacks))) / (1 + shared);

export const aceMean = () => ACE_TIERS.reduce((n, [m, w]) => n + m * w, 0);
