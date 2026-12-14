# Lab fixes from training-ground tests (2026-10-20/21)

## Shared multipliers
- M_normal = (1+FinalPDMG)(1+Neutral)(1+attr 0.14)(1+race 0.14)(1+FinalDMG)(0.75+Size%)  — player arrows/normal. Test values: 2.14, 2.446, 1.14, 1.14, 1.42, 0.75+1.338 -> 20.169
- M_beast = same but (1+Size%) -> 22.5846 — falcon and warg
- Boss Phreeoni Lv.160: one factor x0.145689 on every source.
- Focused Shot mark: +8%/stack additive, max 5 (x1.40), 10 s, refreshed by FS/FS II. Applies to normal, Owl, DS, FS, Precision. NOT falcon or warg.

## Player attacks (CritDMG = panel Crit DMG Bonus, 3.90)
- Normal: M_normal x (CritDMG x P.ATK + P.DMG)
- Owl's Eye Lv10: M_normal x (CritDMG x 3 x P.ATK + P.DMG) (coef 100+20 x lv %)
- Precision Lv10: 10 s every 40 s; each attack = 3 arrows each M_normal x (CritDMG x 2.40 x P.ATK + P.DMG); attack rate x0.67 while active; procs continue.
- Active skills NON-crit: M_normal x (1.116 x (coef x P.ATK + flat) + arrows x P.DMG). DS 2 arrows (cadence ~3.25 s under auto), FS 1 arrow (20.5 s).
- Shadow procs crit: M_normal x (CritDMG x (coef x P.ATK + flat) + arrows x P.DMG). DS II Lv7 195%+1590 2 arrows ~36-38%/normal. FS II Lv5 375%+800 1 arrow ~30-34%/normal.

## Falcon (Hawk Mastery Lv10)
- B = 80 + 2 x max(DEX,INT) + floor(DEX/8)^1.8 + 2 x INT
- Falconry bird: M_beast x (CritDMG x 2B + P.DMG)
- Blitz: 3 hits x M_beast x (CritDMG x 4B + P.DMG) (no +2400; cast level no effect)
- FA: 3 hits x M_beast x (CritDMG x 8B + P.DMG) (~40 s cd)
- Hawk Boomerang: N hits (N = Ace Tamer stacks consumed, <=3), each = one FA hit x1.30.
- Active x1.30 (Hawk Mastery): ~85% of active casts; Nature Friendly procs never get it.
- Ace Tamer Lv10: every falcon AND warg hit x1.20/1.25/1.30 (~60% at 1.30); NF procs get it too.
- Nature Friendly Lv10: Blitz+FA procs ~0.53/s (0.71/s with Ace Tamer).

## Warg (follow)
- Warg Rider Lv10: P.ATK +50% (additive with True Sight +50%).
- Wolf A: M_beast x (CritDMG x 7.5 x P.ATK + P.DMG), always crit, Ace tiers. Wolf B = A x 1.0196.
- Warg Bite bleed: 2.5% Max HP/s x 4 s; not on MVP/Mini/Boss.

## Other
- Per-hit cap 12,499,999,744. Normal rate 3.3-3.46/s (ASPD 1691, Final ASPD 105%). Beetle King P.DMG +1920.

Test panel stats: P.ATK 8384 base (12576 with Warg Rider), DEX 514, INT 296, CritDMG 390%, P.DMG 5416 (7336 with Beetle King).

---

## Implementation notes (Claude, 2026-10-22)

Code: `app/src/core/measured.ts` (formulas + constants), `app/src/core/engine-api.ts` (contract API),
regression `app/src/core/measured.test.ts`.

- Boss factor is not hard-coded: Final P.DMG uses net = bonus − reduction, `1+net` or `1/(1−net)` when
  negative (D1), and race/attribute bonus come from the panel for the target. For Phreeoni Lv.160 this
  gives 0.28321 × (1.255/1.14) = 0.145689 exactly. Also applied to the old workbench path
  (`referencePacketHit`), which used to clamp to 0.
- Owl's Eye coefficient 100+20×lv is now applied in both paths (`referenceFactor` override).
- Marks sit inside the final floor (one hit table per mark count).
- Ace tiers in "timeline" mode use 15% ×1.20 / 25% ×1.25 / 60% ×1.30 (mean 1.2725). The 15/25 split is
  an assumption; only "~60% at 1.30" was measured.
- Rates not given by the spec and taken from runs/tooltips: Falconry bird 0.408 per normal (C2 totals:
  73.46M other / 779,157), Prowling Wolf 2%/normal, Wolf Fang bite 12% when no Prowling, bleed 50%.
  NF procs split equally between Blitz and FA. Boomerang cadence (every 7 s, 3 stacks) is unmeasured.
- Bleed on the training dummy is booked at the hit cap per tick (H1/DS runs). Bleed vs normal (non-boss)
  monsters is omitted with a warning (no Max HP data).
- Known residuals vs game (per hit): player sources −22…+7 (panel % shown to 2 decimals); falcon bird +57,
  Blitz cast +54, FA cast +23 (≤1e-4 relative). The ±20 target is missed on those three; no single
  rounding rule fits all three falcon values.
- Observation, not modelled: in C2/DS1/DS2 Owl's Eye hit with P.DMG 5416 (2,087,737 / 3,076,986) even
  though normals used 7336; in DS3/FS1 Owl used 7336. Spec values (7336) are used.
- Not modelled: Double Strafe II Final P.DEF debuff on bosses (warning), gear→stat conversion (gear is
  listed in `unsupported`; use `baseStats`), pet damage.
