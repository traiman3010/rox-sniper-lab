import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export default defineConfig({
  root,
  resolve: {
    alias: {
      "@engine-api": path.resolve(root, "../engine/src/core/engine-api.ts"),
    },
  },
  test: { include: ["qa/integration.test.ts", "qa/presets.test.ts", "qa/ranking.test.ts", "qa/divinity.test.ts", "qa/divinity-ranking.test.ts", "qa/suggestions.test.ts", "qa/owned-inventory.test.ts", "qa/best-build.test.ts", "qa/card-sets.test.ts", "qa/owned-sync.test.ts", "qa/awakening.test.ts"] },
});
