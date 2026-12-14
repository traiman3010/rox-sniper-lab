# Decisions (owner, 22 Oct 2026)

These are the owner's rulings. The engine follows them; anything else is labelled `approx`.

## Owner decisions

- **Timeline**: 60 s from fight start. True Sight is cast at 0 s and 40 s and lasts 20 s, or 28.75 s with the True Sight I (Lv5) shadow node.
- **Downtime skills are simulated on the timeline**: True Sight, Precision (10 s every 40 s), Falcon Assault (every 40 s), Hawk Boomerang (every 7 s, unmeasured), Spooky Lamp buff (every 40 s).
- **Effects that stay up count as 100%**: Focused Shot 5 stacks, Vesper set, Mystic Longbow and similar. Improve Concentration (60 s buff, 20 s fixed cooldown) is treated the same way.
- **Spooky Lamp is ★5** (owner, 14 Dec 2026; it was ★4 until then). The owner has no Senoumaru card. Saved browser sessions written before 14 Dec are moved from ★4 to ★5 once (`migrateSpookySession`).
- **Weapon size penalty**: Large ×0.75, Medium/Small ×1. Falcon and wolf are always ×1.
- **Accuracy target for A/B comparisons**: 1–2%.
- **True Sight P.ATK** (in-game panel, 22 Oct): bare 8384 → 12576 with Warg Rider → 16768 with Warg Rider + True Sight. True Sight adds +50% in the same additive bucket as Warg Rider. Verified.
- **Spooky Lamp tooltips** (22 Oct screenshots): ★4 in PvE, using a skill gives Elegy, damage to monsters +40% for 12 s. ★5 makes the PvE duration 24 s; the rest of ★5 (Soul Shock, ASPD −500%) is PvP only. Cooldown is 40 s at both ★4 and ★5. A later tooltip (24 Oct) adds the Ghostly Zone: 6 s, Adaptive DMG 2000% of Adaptive ATK to monsters. **This reverses the earlier "no PvE Elegy damage" ruling** (SP1/SP2 measured it as skill 9602101).
- **Skipped on purpose** (owner, 22 Oct): Gale Whistle (rarely used), the DS II Final P.DEF debuff, and pet damage.
- **Improve Concentration**: the owner expects −50 percentage points (e.g. MVP 430% → 380%). To be confirmed by test B in `TEST-PLAN.md`.
- **P.DMG Bonus Rate**: a rate change multiplies the panel's flat P.DMG Bonus directly (owner rule; approx). On Large this barely matters: flat P.DMG (5,416) is about 0.04% of a crit packet (Crit DMG × P.ATK ≈ 13.3M).
- **Attack rate**: the in-game rate reaches about 5–5.5/s and never 6. Presets default to 5.25/s, with a hard cap of 6/s. Bare-test fixtures keep the measured 3.38/s.

## How the engine applies them (Claude, 22 Oct)

- **Per-hit cap 12,499,999,744** applies to the Warg Bite bleed tick only (25 Oct, owner approved; L1 measured hits up to 561.6B). It used to clamp every final hit.
- **Focused marks** ramp up in the first second from FS/FS II procs. On the timeline that is about 100% uptime.
- **True Sight**: P.ATK +50% (**exact**, panel 16768) is added to the panel's Increase P.ATK bucket. For the captured Large panel that bucket is `atkBucket` 7.636 (multiplier-anchor, extrapolated), so the gain is ×(7.636+0.5)/7.636. The rest stays approx: True Sight also gives Crit DMG +100% (when 2×Final P.PEN < Crit DMG) and +20% damage. True Sight I adds Final P.DMG +17.5% only while True Sight is up; this is an assumption.
- **Damage Increase pool** (24 Oct, owner approved; TS1-bar-asis, SP1/SP2): Focused marks, True Sight +20% and Spooky +40% (★4 and ★5) are one additive pool, 1 + 0.08·marks + 0.20·[TS] + 0.40·[Spooky]. Sources without marks (falcon, warg) get 1 + 0.20·[TS] + 0.40·[Spooky]. Arrow Array is a separate ×1.20. **Superseded 8 Nov: Array is +0.20 in this pool (see below).**
- **Improve Concentration**: Final P.DMG RED of the target −50 percentage points (old-sheet reading). The game text may mean a proportional 50%, which would be a much larger gain. Unverified.
- **Elemental Arrow Array**: +20% for 8 s every 20 s (owner, 25 Oct; was 30 s from the Lv10 cooldown). The skill text says "from party members", so it may not apply to the caster.
- **Spooky Lamp stars**:
  - ★4: buff +40% for 12 s (**exact**, tooltip). ★5: +40% for 24 s (**exact**, tooltip). ★1–3 are not seen; they are assumed equal to ★4 (approx).
  - **Elegy has PvE damage** (24 Oct, owner approved; reverses the 22 Oct ruling, and `spirit.legacyElegy` is removed). A zone at every Spooky cast (0 s and 40 s), 6 ticks at 1/s. Each tick = floor(CritDMG × 2 × 20 × P.ATK) × M_normal × pool, with no P.DMG, always crit, the per-hit cap, and the same at ★4 and ★5. The ×2 is calibrated from SP1/SP2, not explained, so the source is labelled approx ("ประมาณ").
  - **Cooldown 40 s at ★4 and ★5** (**exact**, owner in game, 22 Oct). The game file row says 50 s, which is not what the game does. `spirit.period` can still override it for experiments (labelled approx).
  - Permanent spirit stats are not re-added.
- **Shadow nodes**: every node returns a status. Modelled nodes are DS I/II, FS I/II, Falconry Mastery I/II, Wild Awakening I/II, True Sight I/II, Ace Tamer, Prowling Wolf, Nature Friendly I and Improve Concentration I. Stat nodes are already in the panel; CC/PvP/trap nodes have no PvE damage effect. Only DS II Lv7 and FS II Lv5 are `exact`; the rest are `approx`.
- **Not modelled**: Gale Whistle, the DS II debuff and pets (skipped, see above), Wild Awakening II true damage (it does not work on bosses anyway), extra Ace stacks' damage bonus, and any ASPD→attack-rate curve. An ASPD change is reported as "no effect" at the cap; below the cap it is reported as "not converted".

## Large-preset engine update (Claude, 25 Oct, owner approved)

- **In-combat gear effects** are toggles under "เอฟเฟกต์ระหว่างสู้" in the buffs window. They start from what the gear implies (`defaultCombat` in `ui/src/engine-bridge.ts`):
  - Tender (Fat Tiger [Day]+[Night]), Flash (divinity slot 8 with Flash), Nian [Day], Faceworm Queen set (+ weapon refine), Vesper (3 pieces, full stacks), Mystic Longbow (full stacks): on when equipped.
  - Alien Adacic set: off by default (not in the captured gear).
  - Ace Tamer: from the shadow node and the Time Holder card.
- These stacks and timed effects are used only in the damage simulation; the stat panel stays as captured.
- **Tender / Flash / Nian** do not apply to Elegy (L4 / L9). Improve and Vesper / Mystic do.
- **Elemental Arrow Array** cycle 20 s (owner); still a manual buff.
- **Precision** attack rate ×0.84 (was 0.67).
- **Large P.ATK bucket** 6.6 (was 7.636) for True Sight / Nian / Vesper P.ATK%.
- **Improve Concentration** stays RED − 50 points (verified ×1.38937 on Large, L9). The bare-dummy result (×1.1366 vs ×1.165 predicted) is still unexplained.
- **Elegy** ×2 = tooltip 2000% + Spooky ★1 +2000% (owner screenshot).


## Spear of Eternity (Claude, 7 Nov, owner approval relayed by the project coordinator)

- **Spear of Eternity Flash** is a toggle under "เอฟเฟกต์ระหว่างสู้": separate ×1.84, 6 s every ~12–15 s (engine cycle 13 s). Default on only when slot 1 has light. It also shows in the Divinity editor and ranking.
- **Slot 8 Flash** logic is unchanged and already follows its own light, so it defaults off when the synced slot 8 has light=false. The owner confirmed slot 8 had no light in L10.
- Both lit at once is allowed and multiplies. Every snapshot so far has one lit slot, but a game limit of one is not confirmed, so the UI does not enforce it.
- **The staged 7 Nov snapshot is not the web base.** `data/preview-catalog.json` and `data/local-character.json` are unchanged.
- **No engine bug behind the ×2.974 gap**: it comes from stacks and buffs that are not on the panel (see FORMULAS.md).

## Arrow Array in the additive pool (Claude, 8 Nov, owner approved)

- **Elemental Arrow Array** is now +0.20 inside the additive Damage Increase pool, 8 s every 20 s, with the same manual toggle. It replaces the separate ×1.20. The L10 fit gives ×8/7 with 5 marks and ×1.1 with TS + Spooky up.
- **Improve Concentration was on during L10** (owner).

## Eternal Chaos (Claude, 8 Nov, owner approved)

- **Eternal Chaos** has two rows under "เอฟเฟกต์ระหว่างสู้" in the Buffs & Skills window. Both start on, because the owner says most parties keep it up (20 s buff, CD 30 s, reset by procs → treated as 100% uptime). Each can be switched off. Both add Final P.DMG Bonus points.
- **One total level T** (both performers' Eternal Chaos levels; max 20; Ensemble Marionette counts as Lv.5) drives both rows, default 20. The tooltip says the effect level is floor(T / 2).
  - **MAX**: 30 + 4 × floor(T / 2) + 0.6 × caster INT or AGI / 50, continuous. T 20 → 70 (tooltip), 17 → 62, 15 → 58 (the owner's number). The stat box is the casting teammate's; empty counts as 0.
  - **Shadow**: (12 + 6 × own Shadow level) × T / 20, Final P.DMG only. Lv.4, T 20 → 36.
- **Check against the owner's two in-game buffs** (caster INT 11714 both times, 0.6 × 11714 / 50 = 140.568):
  - T 17: M = 62 + 140.568 = 202.568, P = M + 30.6 = 233.168 (screen 202.57 / 233.17).
  - T 20: M = 70 + 140.568 = 210.568, P = M + 36 = 246.568 (screen 210.57 / 246.57).
- **Alternative reading**: base fixed at 58 with caster INT 12714 for the second buff also fits it, but then the first buff needs base 62 at a lower total. The T-based base explains all three numbers (58, 62, 70) and the tooltip, so the engine uses it. The owner can confirm by checking the caster's INT at the time of the second screenshot.
- **Both rows together** are added; the skill text says performances in one area do not stack. The buff screens show both parts in one Final P.DMG number, which fits this.
- **Owner, 8 Nov (later)**: the caster's INT was 11714 in both screenshots, so the T-based base stands and the fixed-58 reading is dropped. The caster went from Eternal Chaos Lv.7 to Lv.10 between the screenshots; the fit gives T 17 → 20, i.e. the other performer counts as Lv.10. The INT/AGI box now defaults to 11714 and stays editable. **L10 had no Eternal Chaos**: switch both rows off to compare with L10.

## 14 Dec 2026 overnight work (owner asked; Claude's modelling choices, all `approx` until measured)

- **Card sets follow the worn cards** (`ui/src/card-sets.ts`). A set is complete when every member (any of its alternative ids) is worn; its effect is on only then. Counted in damage: Fat Tiger (Tender), Faceworm Queen, Ultraman 4-card (`alien`), the Day+Night boss sets Atlas / Dr. Tenma / Sweet Hello Kitty / Sweetheart and Lively Cinnamoroll / Conqueror (`bossSet`), Ranger Cecil (`cecil`), Vesper card set (+35 Final P.DMG/M.DMG, static), Christmas 2026 See Through (`seeThrough`). Every other set is shown as text only. The web panel "เอฟเฟกต์เซตการ์ด" marks which.
- **Proc sets on the timeline**: first proc after 1/(chance × attack rate), then cooldown + the same wait; the window length is the card text's. Boss sets: separate ×1.20 vs MVP/Mini/Boss, 10 s, CD 20 s, 10% (different Day/Night sets do not stack: the best one is taken, Dr. Tenma first because of its +75 Neutral Enhance). Cecil: ×1.30, 12 s, once per 20 s, 5%. See Through: ignore 0.10 Final DMG RED and ×1.10 (10 stacks taken at once), 10 s, once per 20 s, 20%. Whether these multiply with the Ultraman ×1.20 or share a pool is not known (they multiply here).
- **Reaper's Scythe Flash** (Divinity slot 8): +84 Final DMG only when the target's element is the archer's highest elemental enhancement (Neutral); +28 otherwise (tooltip, not measured). Before this the engine gave +84 on every target.
- **Christmas 2026 cards**: the 8 obtainable cards come from client 4.3.2.261211.2 tables (`data/cards-extra-20261214.json`, merged by `prepare-preview.mjs`). The Garm (2025) cards are last year's.
- **Best Build all-around**: per preset, every top-level (Lv.160) MVP/MINI of the preset's size, one target per element + race + RED; the score is the geometric mean of per-target ratios (also used for RED groups). "บอสที่เลือก" still finds the best build for one boss.
- **1 hit, no buffs**: the normal-arrow per-hit with no buffs, no in-combat effects, no Focused marks; for checking one hit on a boss in game.
