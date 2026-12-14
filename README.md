# ROX Sniper Lab

> **About this public repo:** it holds the code only: the engine, the UI, tests, scripts and docs.
> `data/` (character data from game syncs, plus item/monster tables and icons from the game client),
> the engine's research fixtures and the training runs are not included, so the tests and the web
> need a local copy of that data to run. Dark mode is the default (toggle in the header).

Wind Hawk damage engine and equipment UI in one folder. Copied from `ROX\claude\` on 22 Oct 2026; nothing in `claude\` was moved or changed.

| Folder | What it is |
|---|---|
| `engine\` | Damage engine. `src\core\engine-api.ts` is the public API, and `measured.ts` holds the measured formulas. Also includes their dependencies, `buff-model.ts` (buffs, Spooky stars, attack rate), all tests, and the fixtures the tests read (`research\`, `references\`). |
| `ui\` | Equipment UI (React/Vite). It imports only `engine-api.ts`. `src\engine-bridge.ts` adapts the schema, and `src\equipment-stats.ts` is the approximate gear→stat projection. Tests are in `qa\`. |
| `data\` | The **one** copy of the JSON data, sprite icons and `preview-catalog.json`. The engine and the UI both read it. |
| `docs\` | `DECISIONS.md` (owner rulings), `FORMULAS.md` (training-ground formulas), `ENGINE-CONTRACT.md`, `INTEGRATION.md`. |
| `training\` | Copy of the training-ground runs and notes. |
| `archive\` | Old docs and QA output that are no longer current (old README, CLAUDE-NEXT, TRAINING-TEST-PLAN, ENGINE-REQUESTS, QA screenshots/results). |

## Running

Node comes from `ROX\claude\runtime\node\node.exe` (v24); the system Node 18 is too old for vitest 5. Packages resolve from `ROX\node_modules`, so no install is needed.

```bat
set NODE=..\..\claude\runtime\node\node.exe

cd sniper-lab\engine
%NODE% ..\..\node_modules\vitest\vitest.mjs run                 & rem 461 tests
%NODE% ..\..\node_modules\typescript\bin\tsc -p tsconfig.app.json --noEmit

cd sniper-lab\ui
%NODE% ..\..\node_modules\vitest\vitest.mjs run --config qa\vitest.config.ts   & rem 19 tests
%NODE% ..\..\node_modules\typescript\bin\tsc --noEmit -p tsconfig.json
%NODE% ..\..\node_modules\vite\bin\vite.js build                 & rem -> ui\dist (copies data in)
start-preview.cmd                                                & rem dev server http://127.0.0.1:5181/
%NODE% prepare-preview.mjs                                       & rem rebuild data\preview-catalog.json
```

The UI uses port **5181**, so it does not clash with the original preview (5180) or the old app (5173/5174). The sync button still proxies `/api` to the existing helper on 5175. Browser storage is per port, so drafts saved on 5180 do not appear here.
