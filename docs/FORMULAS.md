# Lab fixes from training-ground tests (2026-10-20/21)

## Shared multipliers
- M_normal = (1+FinalPDMG)(1+Neutral)(1+attr 0.14)(1+race 0.14)(1+FinalDMG)(0.75+Size%)  — player arrows/normal. Test values: 2.14, 2.446, 1.14, 1.14, 1.42, 0.75+1.338 -> 20.169
- M_beast = same but (1+Size%) -> 22.5846 — falcon and warg
- Boss Phreeoni Lv.160: one factor x0.145689 on every source.
- Focused Shot mark: +8%/stack additive, max 5 (x1.40), 10 s, refreshed by FS/FS II. Applies to normal, Owl, DS, FS, Precision. NOT falcon or warg.
- Marks + True Sight (TS1-bar-asis, 23 Oct): one additive bucket 1 + 0.20·[TS] + 0.08·stacks (TS, 5 stacks: ×1.60, not 1.20×1.40); normal 2,166,202 → 2,888,270 for 0 → 5 stacks.
- Spooky Lamp +40% (SP1/SP2, 24 Oct) joins the same pool: 1 + 0.08·stacks + 0.20·[TS] + 0.40·[Spooky]. Normal on the dummy (new gear, 5 marks): none 1,537,883; Spooky 1,977,279 (1.8/1.4); TS 2,826,309; TS+Spooky 3,532,886 (2.0/1.6). True Sight is also a separate ×1.608 here (P.ATK +50%, Crit DMG +100%). Its +0.20 ends about 0.5 s before the P.ATK part.
- Elegy (Spooky zone, skill 9602101, SP1/SP2): 6 ticks at 1/s per cast. Each tick = floor(CritDMG × 40 × P.ATK) × M_normal × pool, with no P.DMG and always crit. The tooltip says 2000%; the fit gives 2.000 × that. The fit uses three measured ratios: TS normal ×1.60807, TS Elegy ×1.67335, and Elegy/normal 36.122 (37.588 with TS). They give Crit DMG 392.1%, P.DMG/P.ATK 0.421 and scale 2.000001, assuming True Sight P.ATK ×4/3. Ticks: 55,550,914 (Spooky, 0 marks) → 71,422,598 (5 marks); 106,235,870 (TS+Spooky, 0 marks) → 132,794,837 (5 marks).

## Player attacks (CritDMG = panel Crit DMG Bonus, 3.90)
- Normal: M_normal x (CritDMG x P.ATK + P.DMG)
- Owl's Eye Lv10: M_normal x (CritDMG x 3 x P.ATK + P.DMG) (coef 100+20 x lv %)
- Precision Lv10: 10 s every 40 s; each attack = 3 arrows each M_normal x (CritDMG x 2.40 x P.ATK + P.DMG); attack rate x0.84 while active (L4, 25 Oct; was 0.67); procs continue.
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
- Per-hit cap 12,499,999,744 applies to the Warg Bite bleed tick only (L1, 24 Oct: other hits reach 561.6B). Normal rate 3.3-3.46/s (ASPD 1691, Final ASPD 105%). Beetle King P.DMG +1920.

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


---

## sniper-lab engine fixes (Claude, 22 Oct 2026)

Paths above now map to `sniper-lab/engine/src/core/*` and `sniper-lab/data/*`.

- **Per-hit cap**: each final hit is capped after Ace/Hawk/Wild Awakening/buffs. Expectations are taken over Ace/Hawk tiers, with each tier capped. FA (manual and Nature) and Blitz are now booked per hit, 3 hits per cast/proc.
- **Attack rate** is an input, capped at 6/s. Nature procs per attack = measured rate/3.38 × (30+node%)/30.
- **Buffs, shadow nodes and stars**: see `DECISIONS.md`. All are approx; none were measured on the training ground.


---

## Large preset vs Phreeoni (L1–L9, 24–25 Oct; claude/training/runs)

Regression: `engine/src/core/large-combat.test.ts` (engine / measured per hit, all within 0.07%).

- **No per-hit cap** except the Warg Bite bleed tick (L1: hits up to 561.6B).
- **Final P.DMG vs RED**: 1 + (FPD − RED) when ≥ 0, else 1 / (1 − (FPD − RED)); Phreeoni RED 3.671. L3 (FPD 329%) sits on the negative branch, so L4/L3 = 1.2841 / 0.72637 = 1.76782 exactly.
- **Improve Concentration**: RED − 50 points. L9 / L8 = 1.7841 / 1.2841 = ×1.38937 on every state, Elegy included.
- **P.DMG**: flat P.DMG × (1 + P.DMG Bonus Percentage); 5416 × 1.84 on Large.
- **True Sight on Large**: Crit DMG +100 and P.ATK +50% in a bucket of ≈ 6.6 (L5: TS ×1.19429 on normals = 1.1095 crit × 1.0764 P.ATK). The UI scales the projection anchor 7.636 to 6.6.
- **Fat Tiger [Day]+[Night] "Tender"**: Crit DMG +200 points, 10 s every 20 s from the first hit. 1.5150 / 1.2428 = ×1.2189 = 11.124 / 9.124; with TS 12.124 / 10.124 = ×1.1976.
- **Divinity slot 8 "Flash"** (target element = highest Enhance): Final DMG 42 → 126 points, 10 s, repeats every ~24 s. ×1.5915.
- **Nian Dragon [Day]**: P.ATK +15% in the bucket, 6 s every 18 s (L4 Precision ×1.0213).
- **Faceworm Queen set**: an extra hit of (10% + 2.2% × (refine − 5)) of each normal / Precision arrow, without Focused marks; gets TS / Tender / Flash / Spooky / Nian. +11 → 23.2%; L8a 205,957,872 / 887,749,418 = 0.2320.
- **Precision**: attack rate ×0.84 during the window (L4: 84 attacks in ~19 s), 3 arrows per attack.
- **Elegy**: floor(CritDMG × 40 × (P.ATK + 4 × M.ATK)) × M_normal × pool; no Tender / Flash / Nian. 40 = tooltip 2000% + Spooky ★1 "+2000%". The M.ATK term fits Large to 6e-5 (×1.0230) and explains why TS raises Elegy (×1.1926) a little less than normals (×1.1943).
- **Vesper (5 stacks, level k)**: P.ATK +3(k+1)% per stack in the bucket, Final DMG +1.6(k+1) points per stack (III: +60% / +32). **Mystic Longbow (30 stacks)**: Neutral Enhance +(2 + 2k)% per stack (II: +180%). L2 / L4 at full stacks ×1.65–1.78 per hit.
- **Ace Tamer**: no shadow node = 1.20 / 1.25 / 1.30 mix; shadow = 5 × 7.2%; shadow + Time Holder card = 6 × 7.6%; × node 1.026. Boomerang hits = stacks. L8b falcon singles 3.00–3.65B base-equivalent (up to ×1.49 over the engine's pre-Ace bird).
- **Alien Adacic set**: ×1.20 (separate) vs MVP / Mini / Boss, 10 s, CD 20 s, 3% per hit → first proc after 1 / (0.03 × rate), then every 20 s + that wait. Not seen in L3–L9.
- **Elemental Arrow Array**: ×1.20, 8 s every 20 s (owner). Note: L6b (Array on) and L7 (off) had identical per-hit values, so it may not affect the caster's own damage; it stays a manual toggle.
- **Beasts on the boss**: per-hit only partly measured (seq-0 rows merge; see claude/training/runs L8a/L8b).


---

## Large preset, Spear of Eternity (L10, 7 Nov; claude/training/runs)

Regression: `engine/src/core/large-spear.test.ts`. Panel from staged snapshot 20261107T030109328931Z, used as test input only.

- **Divinity slot 1 Spear of Eternity "Flash"**: damage vs monster / MVP / Mini / Boss ×1.84 as its own multiplier, not in the Final DMG pool. 13 on/off steps are all ×1.84000, on top of Tender, Nian, True Sight, Spooky and Precision. Elegy gets it too (366.655B → 674.646B). 6 s; tooltip CD 12 s; window starts measured 12.05–15.4 s apart, so the engine uses a 13 s cycle (uptime 46%).
- **Slot 8 Reaper's Scythe Flash did not proc in L10**: no ×1.5915 step, and the snapshot has that slot unlit. Spear with slot 8 together is unmeasured; the engine multiplies them.
- **The panel-only hit is not the plain measured hit.** Measured baseline 4,595,925,696 vs panel only 1,545,513,207 (×2.974). Engine ladder: Focused marks 2,163,718,489 → Vesper III 5 stacks 2,891,737,195 → Mystic II 30 stacks 3,898,318,126 → Improve 4,615,527,185 (engine / measured 1.0043). None of these is on the panel. Other L10 states are within 0.43–0.73%.
- **Elemental Arrow Array joins the additive pool (engine changed 8 Nov, owner approved)**: L10 steps of ×1.1429 (1.6/1.4) and ×1.1 (2.2/2.0), 8 s every 20 s, fit +0.20 in the Damage Increase pool: 1 + 0.08·marks + 0.20·[TS] + 0.40·[Spooky] + 0.20·[Array]. It does reach the caster's own damage. This replaces the separate ×1.20 and the L6b/L7 note above. Which steps are Array is inferred from timing. Still a manual toggle (buff "Elemental Arrow Array").

- **Eternal Chaos (party song)**: total level T of both performers (default 20). MAX = Final P.DMG Bonus + 30 + 4 × floor(T / 2) + 0.6 × caster INT or AGI / 50 (continuous); Shadow = + (12 + 6 × level) × T / 20. Both go into the same Final P.DMG term that boss RED is subtracted from. Reproduces the owner's two in-game buffs at caster INT 11714: T 17 → P 233.168 / M 202.568; T 20 → P 246.568 / M 210.568. Per-hit effects on the L10 baseline are in `large-spear.test.ts`.
