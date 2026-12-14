> **sniper-lab update, 22 Oct 2026.** The UI now runs from `sniper-lab/ui` on port **5181**, and data is served from `sniper-lab/data`.
>
> - The bridge no longer divides P.ATK by 1.5. It sends `panelIncludes: { wargRider: true }` and `patkBucket` (from the projection's atkBucket).
> - It also sends `attackRate` (default 5.25, editable in the 60 s panel, cap 6) and `autoBar` (learned actives except Precision, which follows its checkbox).
> - All five buffs are calculated by the engine, labelled approx, with uptime shown.
> - The Spooky dialog shows per-star values from `spookyStar`.
> - All shadow nodes are sent; the engine reports a status for each.
> - Text below that says Improve/Array/Spooky are "not calculated", or that the rate is 3.38, is historical.

# Equipment UI -> Claude measured engine, 22 Oct 2026

## Presets / sync / Spooky Lamp stars (latest, 22 Oct)

- Large, Med and Small now load their **own** captured 17 Oct UTC panels/gear/skills/shadows. Small also displays its captured back costume (Promise Umbrella). No live game capture was done for this UI change. PvP is a genuinely empty equipment draft with no panel/projection/PvE damage result; its sync path is not supported yet.
- Targets are the intersection of `engine-api` targets with `boss-targets.json` entries classified MVP/MINI. Normal monsters and dummies are excluded.
- All five buff controls are selectable. True Sight / Precision use the current API; Improve / Elemental Arrow Array / Spooky are **metadata selections only** with visible warnings. They must never be treated as calculated bonuses.
- **Spooky Lamp defaults to star 4** per the user. `BuildInput.spirit = {id: "spooky-lamp", stars: 1|2|3|4|5}` is UI metadata, separate from `pet`. Its own dialog compares current ★4 to the selected star, with rows for buff, Elegy damage and duration/cooldown. Numeric effects are pending; no invented star curve, no legacy default-star-5 formula, no 0%-benefit claim. Permanent spirit stats already in the panel are not added again. Star choice and buff toggle survive preset switches/reload/save/export.
- `src/presets.ts` is a presentation mapping of captured data, not another damage formula. Medium uses timestamp-matched `preset-measurements.json` coefficients. Large/Small retain extrapolated anchor coefficients, labelled approx. New sync baselines remain approx and may need fresh multiplier calibration after a patch/spirit reset.
- The preview proxies `/api` to existing localhost:5175 helper. Sync is manual **status → confirmation → read → review → adopt in this UI**. The confirmation records no temporary buffs and matching Warg/pet state. Reader identity and preset name are checked; no PID is a permanent identity. Unknown item/enchant mapping blocks adoption.
- **No `/api/sync/apply` call.** Read stages evidence under the existing helper's research area; preview adoption only changes its browser-local baseline and archives the previous baseline+draft. It does not write Claude's app profile, engine or training sources. Helper-unavailable/offline states are implemented. A real read/adoption was not exercised because the helper was unavailable during UI QA.
- Original `windhawk-equipment-preview.v1` saves are retained, migrated in memory as Large + ★4 when unspecified. New saved entries retain their source snapshot/preset/target; same-name saves in different presets are separate. Existing unrelated storage fields are preserved. Drafts, baseline overlays and pre-sync history use new key `windhawk-equipment-workspace.v2`, scoped to captured character UID. Saved older builds reopen with their old baseline, rather than silently rebasing onto a newer snapshot.
- `prepare-preview.mjs` now builds all three snapshots and copies 11 public JSON inputs into **this preview only**. Original Claude inputs remain read-only.
- Tests: original engine **439/439**, preview integration/preset tests **16/16**. See `qa/presets.test.ts`; browser evidence/status is recorded separately.

## UX redesign earlier on 22 Oct

The isolated UI now has a loadout board and a persistent per-hit outcome panel. Item editing opens a drawer over the loadout, leaving desktop results visible. The drawer has separate refine/upgrade, Enchant and card sections plus a live impact footer. Mobile starts with equipment and keeps a compact normal/falcon diff bar visible; the editor becomes a bottom sheet. Formula and 60-second output are expandable. Buffs and saves use focused dialogs; unsupported buffs were collapsed in that earlier version; the latest version above makes them selectable. Escape/close returns keyboard focus to the opener. No engine, projection formulas, main app files, actual builds, or storage keys changed in this UX pass. See `qa/redesign-review.json` and screenshots.

User authorized the three points in Claude's screenshot: call only engine-api.ts; never edit measured.ts; keep gear/card -> stat projection in one file, label unvalidated values approx; run the existing 439 tests.

## Files and ownership

- UI is still isolated in `claude/ui-equipment-preview`, localhost:5180. Main app is unchanged.
- `src/engine-bridge.ts`: calls only `claude/app/src/core/engine-api.ts`; adapts the different Catalog/BuildInput schemas. No damage formulas here.
- `src/equipment-stats.ts`: the single approximate equipment/card/Enchant -> panel module. Includes static base properties, table refine/upgrade deltas, card static rows and full-set Enchant awakening recomputation. No parsing effect prose into formulas.
- `prepare-preview.mjs`: regenerates the UI catalog and copies the nine public engine input JSONs into this preview's public/data. Never changes original data.
- `qa/integration.test.ts`: 8 integration regressions using the real engine API and captured Large data.

## Data flow

Captured Large panel + (trial static item totals - captured static item totals) -> approximate projected panel -> engine-api.resolveStats / compare -> results table.

The UI does not compute damage, invent per-hit values, or replace unsupported mechanisms with a second damage engine. Item choices can include real catalog items not owned by the character.

Captured base: `claude/app/public/data/local-character.json`, Large, 2026-10-17T22:07:27.541189+00:00. P.ATK 1,073,582; DEX 12,469; INT 611. It is NOT a new live read. No game process, account or login is accessed.

Projection coefficients: `claude/app/public/data/multiplier-anchor.json`, calibrated Large on 14 Oct, M_ATK 7.635978659553184; M_DEX 2.69023746701847; DEX->ATK coefficient 10. The later Large's hidden multipliers may differ, so changes using them are approx. INT multiplier 1.16 follows the captured Divinity Increase INT rule. No fresh multiplier verification was performed.

Static item tables and sprites: `research/item-system-research-20261020/public-snapshot/`, the user's supplied GDO artifact snapshot. Display % units are converted to fractions only where the Increase-stat buckets require them. Race bonuses and element-target bonuses are separate canonical keys.

## Double counting rules

- The captured final panel already contains all currently equipped sources. Only a stat delta is applied, never all item stats again.
- Warg P.ATK: API expects a panel without its Warg bonus. Adapter divides the projected final P.ATK by the API's Warg multiplier before passing it in, so API reconstitutes the anchor once. This is an algebraic adapter convention, NOT evidence that dividing by 1.5 recovers the game's real hidden Increase P.ATK bucket. True Sight remains approx for the high-stat Large build.
- Gear is sent as an empty list to the damage API because the stat delta is already included. This prevents API's special Beetle King +1920 from being added a second time. Static card stats belong to the projection module; the original UI gear selection is retained in saves/export.
- Shadow rows now come from the captured `shadow.derivedNodes`, not an empty placeholder. Only the four API-supported node IDs are submitted; other nodes are disclosed as unsupported.
- Precision checkbox enables the API Precision skill. Other learned levels are retained. It does not edit the character's learned skill data.

## What is approximate or missing

- Damage rows for this Large build are downgraded to at most `approx`; bare-test exact tags are not presented as Large validation.
- API uses 3.38 attacks/sec measured at ASPD1691/FinalASPD105, not the user's Large 5/sec. Frequency/proc parameters are owned by Claude, not adjusted in the UI.
- API currently treats learned active skill levels as auto-bar entries; learned levels and actual bar are not separated. Nature's learned children and active casts cannot be configured independently through the current contract.
- Full passive/card procs, item special effects, set bonuses and changed Upgrade/Refine/card awakening are not reconstructed. Their original contribution stays anchored while changed contribution is unmodelled. Do not call the output a full loadout optimum.
- Enchant awakening IX->VIII is recomputed across all eligible equipment, with a two-handed weapon counting twice. Flat INT/DEX/ATK Enchant totals truncate after awakening as in the source sheet path. Refine/Upgrade awakening is a separate missing feature.
- P.DMG Bonus Rate changes are reported but not converted to flat P.DMG; pet damage omitted. Defensive/PvP stats may change in the panel while not affecting this PvE engine.
- Improve Concentration, Elemental Array and Spooky Lamp are selectable but their effects remain unimplemented by the API. True Sight and Precision have engine support.
- Reproducing an unchanged baseline is an identity check, not an independent validation of absolute gear conversion. An actual changed-item panel read is needed before upgrading a projection to verified.

## Validation

- Existing Claude app suite: 439/439 passed. Tests run without changing core or training files. Sandbox transform-cache ENOENT was resolved by running the same command outside the sandbox; no tests were weakened.
- 8 additional integration cases: baseline identity/no mutation/Warg once; same-build diff zero; real unowned Mystic Longbow VII; refine+upgrade; static crit card; IX->VIII awakening; invalid star/Enchant rejected; Precision toggle.
- TypeScript noEmit and preview production build pass.
- Browser inspected through CUA: unchanged panel P.ATK 1,073,582; refine11->12 gives P.ATK 1,104,512 and +1.15% under the API's current model. Then selecting Mystic Longbow VII (refine12) gives +1.60% total and normal per-hit +4.01%. These are software-integration observations, NOT new game measurements or recommendations.
- Screenshot: `qa/engine-connected.png`.
- `qa/results.json` / `qa.mjs` refer to the older 20 Oct UI-only round. They are historical and do not validate this engine integration.

## Requested API follow-up for Claude

See `claude/ENGINE-REQUESTS.md`, 22 Oct section: explicit panel-includes-buffs contract, adjustable verified attack rate, separate learned skills/auto bar, all selected Shadow nodes, static gear stat projection and unsupported effect paths. UI can replace its approximate projector when these are provided.
