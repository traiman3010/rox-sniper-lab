// Buff, spirit and attack-rate parameters for the engine API timeline.
// Each value names its source; only values confirmed in game are "exact". Owner decisions: sniper-lab/docs/DECISIONS.md.

/** Eternal Chaos (party song, owner screenshots 8 Nov). The tooltip says the effect level is
 * floor(total skill level of both performers / 2); total T (Lv.10 + Lv.10 = 20 at most; Ensemble Marionette counts as Lv.5).
 * MAX: Final P.DMG Bonus 30 + 4 x floor(T / 2) (T 20 -> 70 = tooltip, 17 -> 62, 15 -> 58 = owner)
 *      + 0.6 x caster INT/AGI / 50, continuous (no floor).
 * Shadow: (12 + 6 x own Shadow level) x T / 20, Final P.DMG only.
 * Reproduces both buffs at caster INT 11714: T 17 -> P 233.168 / M 202.568; T 20 -> P 246.568 / M 210.568. */
export const ETERNAL_CHAOS_TOTAL = 20;
export const ETERNAL_CHAOS_PER_50 = 0.6;
export const ETERNAL_CHAOS_SHADOW_LEVEL = 4;
const totalOf = (total?: number) => (Number.isFinite(total) ? Math.max(0, total as number) : ETERNAL_CHAOS_TOTAL);
export const eternalChaosBase = (total?: number) => 30 + 4 * Math.floor(totalOf(total) / 2);
export const eternalChaosPoints = (casterStat = 0, total?: number) =>
  eternalChaosBase(total) + (ETERNAL_CHAOS_PER_50 * Math.max(0, casterStat || 0)) / 50;
export const eternalChaosShadowPoints = (level = ETERNAL_CHAOS_SHADOW_LEVEL, total?: number) => {
  const lv = Number.isFinite(level) ? level : ETERNAL_CHAOS_SHADOW_LEVEL;
  return Math.max(0, ((12 + 6 * lv) * totalOf(total)) / 20);
};

/** Owner: the in-game rate reaches about 5-5.5/s and never 6. */
export const ATTACK_RATE_CAP = 6;
/** Default for the captured Large/Med/Small presets (owner, 22 Oct). */
export const PRESET_ATTACK_RATE = 5.25;

/** True Sight: 20 s (skill-mechanics model.durationSeconds), fixed CD 40 s. */
export const TRUE_SIGHT_SECONDS = 20;
export const TRUE_SIGHT_PERIOD = 40;
// Verified: bare panel 8384 -> 12576 (Warg) -> 16768 (Warg + True Sight), one additive bucket.
export const TRUE_SIGHT_PATK_PCT = 50; // factor order 2/3, Lv10
export const TRUE_SIGHT_CRIT_PCT = 100; // factor order 4, Lv10 (Crit branch)
export const TRUE_SIGHT_DMG_PCT = 20; // factor order 1, "damage dealt to monsters"

/** Improve Concentration: 60 s buff, 20 s fixed CD, so it stays up (100%). */
export const IMPROVE_IGNORE_PCT = 50; // factor order 1, Lv10

/** Elemental Arrow Array Lv10: +20 points in the additive Damage Increase pool (L10, 8 Nov), 8 s every 20 s. */
export const ARRAY_BONUS_PCT = 20;
export const ARRAY_SECONDS = 8;
export const ARRAY_PERIOD = 20; // owner, 24 Oct (was 30)

export type Verified = "exact" | "approx" | "unverified";

// In-combat gear effects that the captured panel never shows (Large preset, L3–L9, 24–25 Oct).
// Windows start at the first hit (t = 0) and repeat every period.
/** Downhill Fat Tiger [Day]+[Night] "Tender" mark: Crit DMG +200 points. L4–L7: ×1.2192. */
export const TENDER_CRIT_PCT = 200;
export const TENDER_SECONDS = 10;
export const TENDER_PERIOD = 20;
/** Divinity slot 8 "Flash" (target element = highest Enhance): Final DMG +84 points. L4–L7: ×1.5915. */
export const FLASH_FDMG_PCT = 84;
/** Tooltip: a target whose element differs from your highest elemental enhancement gets +28 instead
 * (owner checked in game, 14 Dec 2026: the numbers match). */
export const FLASH_OFF_ELEMENT_PCT = 28;
export const FLASH_SECONDS = 10;
export const FLASH_PERIOD = 24;
/** Divinity slot 1 Spear of Eternity "Flash": damage vs monster/MVP/Mini/Boss x1.84, its own multiplier
 * (not the Final DMG pool). L10: 13 on/off steps all x1.84000, on normals and Elegy alike. 6 s; tooltip CD 12 s
 * plus the proc wait: starts measured 12.05-15.4 s apart, mean about 13 s. */
export const SPEAR_MULT = 1.84;
export const SPEAR_SECONDS = 6;
export const SPEAR_PERIOD = 13;
/** Year of the Dragon Nian [Day]: P.ATK +15% in the Increase P.ATK bucket. L4 Precision ×1.0213. */
export const NIAN_PATK_PCT = 15;
export const NIAN_SECONDS = 6;
export const NIAN_PERIOD = 18;
/** Alien Adacic 4-card set: separate ×1.20 vs MVP/Mini/Boss, 10 s, CD 20 s, 3% per hit (owner; not seen in L3–L9). */
export const ALIEN_MULT = 1.2;
export const ALIEN_SECONDS = 10;
export const ALIEN_COOLDOWN = 20;
export const ALIEN_CHANCE = 0.03;
/** Day+Night boss card sets (Atlas, Dr. Tenma, Sweet Hello Kitty, Sweetheart/Lively Cinnamoroll; Conqueror's
 * after-proc buff): 10% on damage to MVP/Mini/Boss, damage vs MVP/Mini/Boss +20% for 10 s, CD 20 s. The +20% of
 * different Day/Night sets does not stack (card text). Taken as a separate ×1.20 like the Alien set (approx,
 * not measured); Dr. Tenma also gives Neutral Enhancement +75% (its stronger element for a Neutral archer). */
export const BOSS_SET_MULT = 1.2;
export const BOSS_SET_SECONDS = 10;
export const BOSS_SET_COOLDOWN = 20;
export const BOSS_SET_CHANCE = 0.1;
/** Ranger Cecil [Day][Night][Haze]: 5% on Neutral/Wind physical damage, Hunting Pulse +30% Neutral/Wind physical
 * damage vs monsters for 12 s, at most once per 20 s. Client EN text: "does not apply to critical hits", so only
 * non-crit hits (active Double Strafe / Focused Shot) get it (approx, taken as a separate ×1.30). */
export const CECIL_MULT = 1.3;
export const CECIL_SECONDS = 12;
export const CECIL_COOLDOWN = 20;
export const CECIL_CHANCE = 0.05;
/** Christmas 2026 [Day]/[Haze] headgear card "See Through" (client 4.3.2.261202.2+, skill 10109066): 20% on
 * physical damage to MVP/Mini/Boss, 10 s: ignore 10% of the target's Final DMG RED and +1% physical damage taken
 * per hit up to 10 stacks; once per 20 s; unique (one copy only). Stacks fill at the attack rate (owner, 14 Dec:
 * 5 hits/s = full in 2 s); while filling the mean stack count is used (approx). */
export const SEE_THROUGH_MULT = 1.1;
export const SEE_THROUGH_STACKS = 10;
export const SEE_THROUGH_IGNORE = 0.1;
export const SEE_THROUGH_SECONDS = 10;
export const SEE_THROUGH_COOLDOWN = 20;
export const SEE_THROUGH_CHANCE = 0.2;
/** Faceworm Queen set: extra hit of (10% + 2.2% × (refine − 5)) of each normal / Precision arrow. L8a: 0.2320 at +11. */
export const facewormPct = (refine: number) => 10 + 2.2 * Math.max(0, refine - 5);
/** Vesper (Energy Overload) at 5 stacks, improve level k: P.ATK +3(k+1)% and Final DMG +1.6(k+1) points per stack. */
export const VESPER_STACKS = 5;
export const vesperPerStack = (level: number) => ({ patk: 3 * (level + 1), fdmg: 1.6 * (level + 1) });
/** Mystic Longbow at 30 stacks: Neutral Enhance +(2 + 2k)% per stack (II = 6%). */
export const MYSTIC_STACKS = 30;
export const mysticPerStack = (level: number) => 2 + 2 * level;
/** Ace Tamer stacks: no shadow node = 3-tier mix; shadow = 5 × 7.2%; shadow + Time Holder card = 6 × 7.6% (owner). */
export const ACE_MODELS = {
  shadow: { stacks: 5, pct: 7.2 },
  "shadow+timeholder": { stacks: 6, pct: 7.6 },
} as const;
export type AceModel = "none" | keyof typeof ACE_MODELS;

export interface SpookyStar {
  stars: number;
  /** Damage Increase pool shared with Focused marks and True Sight's +20% (SP1/SP2). */
  buffPct: number;
  seconds: number;
  period: number;
  /** Elegy zone: `ticks` hits per cast of CritDMG x coef x scale x P.ATK (tooltip 2000%). */
  elegyCoef: number;
  /** Tooltip 2000% + Spooky ★1 "+2000%" (owner screenshot, 25 Oct) = ×2; SP1/SP2 measured 2.000. */
  elegyScale: number;
  elegyTicks: number;
  verified: { buffPct: Verified; seconds: Verified; period: Verified; elegy: Verified };
  source: string;
}
export interface SpookyOptions {
  /** Cooldown override in seconds (owner: 40 s at star 4 and 5; game file row says 50). */
  period?: number;
}

/** Elegy (skill 9602101): tooltip "Adaptive DMG 2000% of Adaptive ATK", 6 s zone, 1 tick/s.
 * SP1/SP2 (24 Oct): every tick = floor(CritDMG x 40 x P.ATK) x M_normal x pool, no P.DMG,
 * always crit (no spread), i.e. 2.000 x the tooltip 2000%: the Spooky ★1 effect adds another 2000%. */
export const ELEGY_COEF = 20;
export const ELEGY_SCALE = 2;
export const ELEGY_TICKS = 6;
/** Adaptive ATK ≈ P.ATK + 4 × M.ATK (fit on Large, L5/L9 25 Oct; approx). */
export const ELEGY_MATK_WEIGHT = 4;

/** Spooky Lamp cooldown: 40 s at star 4 and 5 (owner, 22 Oct); game file row says 50 s. */
export const SPOOKY_PERIOD = 40;
export const SPOOKY_PERIOD_GAME_FILE = 50;

/**
 * Spooky Lamp by star. In-game tooltips (owner screenshots, 22 Oct):
 * star 4 PvE: using a skill gives Elegy, damage to monsters +40% for 12 s;
 * star 5: the PvE duration becomes 24 s (rest of star 5 is PvP only).
 * The Elegy zone damage (6 ticks per cast) is the same at star 4 and 5 (not seen at 5).
 * Cooldown 40 s at star 4 and 5 (owner, in game).
 * Stars 1-3 are assumed equal to star 4 (not seen).
 */
export function spookyStar(stars: number, opts: SpookyOptions = {}): SpookyStar {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5)
    throw Error(`Spooky Lamp ต้องเป็น ★1–★5 (ได้ ${stars})`);
  const seen = stars >= 4;
  const five = stars === 5;
  const period = opts.period && opts.period > 0 ? opts.period : SPOOKY_PERIOD;
  return {
    stars,
    buffPct: 40,
    seconds: five ? 24 : 12,
    period,
    elegyCoef: ELEGY_COEF,
    elegyScale: ELEGY_SCALE,
    elegyTicks: ELEGY_TICKS,
    verified: {
      buffPct: seen ? "exact" : "approx",
      seconds: seen ? "exact" : "approx",
      period: seen && period === SPOOKY_PERIOD ? "exact" : "approx",
      elegy: "approx",
    },
    source: `tooltip ★4/★5; คูลดาวน์ ${period} วิ${period === SPOOKY_PERIOD ? " (ตรวจในเกมแล้ว)" : " (ค่าทดลอง)"}; Elegy เทียบ SP1/SP2`,
  };
}

/** Window test for a buff cast at 0, period, 2 x period, ... lasting `seconds`. */
export const inWindow = (time: number, period: number, seconds: number) =>
  seconds >= period || time % period < seconds;
