import path from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    globals: true,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/dev/**", "src/app/**"],
      thresholds: {
        // M0 gate (docs/TESTING.md section 4).
        "src/platform/money/**": { lines: 90 },
        "src/platform/dates/**": { lines: 90 },
        "src/platform/prefs/**": { lines: 90 },
        "src/platform/actor/**": { lines: 90 },
        "src/ui/data/data-table/state/**": { lines: 90 },
        // M1 phase 2 kernel gate (plan: kernel coverage at least 90 %).
        "src/platform/ids/**": { lines: 90 },
        "src/platform/clock/**": { lines: 90 },
        "src/platform/problem/**": { lines: 90 },
        "src/platform/crypto/**": { lines: 90 },
        "src/platform/logger/**": { lines: 90 },
        "src/platform/action/**": { lines: 90 },
        "src/platform/outbox/**": { lines: 90 },
        "src/platform/idempotency/**": { lines: 90 },
        "src/modules/audit/**": { lines: 90 },
        // M1 phase 3: the permission resolver is fully covered.
        "src/modules/identity/engine/**": { lines: 100, branches: 100 },
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: [
            "src/**/*.test.ts",
            "scripts/**/*.test.ts",
            "tests/lint/**/*.test.ts",
            "tests/tokens/**/*.test.ts",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "component",
          environment: "jsdom",
          include: ["src/**/*.test.tsx"],
          setupFiles: ["./tests/setup/component.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["./tests/integration/global-setup.ts"],
          testTimeout: 30_000,
        },
      },
    ],
  },
});
