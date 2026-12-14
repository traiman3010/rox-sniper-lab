import { defineConfig } from "vitest/config";

// Tests read fixtures relative to this folder (research/, references/) and the
// shared data folder at ../data. Run from sniper-lab/engine.
export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
