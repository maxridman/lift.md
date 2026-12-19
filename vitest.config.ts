import path from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

/**
 * Code that only integration tests reach (it needs Postgres) gets its floor
 * in the integration run: CI runs `COVERAGE_SCOPE=integration vitest run
 * --project integration --coverage`, and the unit job keeps the other floors.
 */
const integrationFloors = {
  "src/platform/outbox/**": { lines: 90 },
  "src/platform/idempotency/**": { lines: 90 },
  // Service and data access; the history card (ui/) is covered by its component test.
  "src/modules/audit/{service,db}/**": { lines: 90 },
  // Service and data access; actions and the bell (ui/) run in the e2e suite.
  "src/modules/notifications/{service,db}/**": { lines: 90 },
  // M1 phase 8 (plan: register services at least 80 %).
  "src/modules/register/service/**": { lines: 85 },
  "src/modules/identity/service/preferences.ts": { lines: 90 },
};

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    globals: true,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/dev/**", "src/app/**"],
      thresholds:
        process.env.COVERAGE_SCOPE === "integration"
          ? integrationFloors
          : {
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
              // M1 phase 3: the permission resolver is fully covered.
              "src/modules/identity/engine/**": { lines: 100, branches: 100 },
              // Company directory (ADR-062): register-file parsing and search ranking (plan step 2: at least 90 %).
              "src/modules/companydir/engine/**": { lines: 90 },
              // M1 phase 10: the streaming XLSX reader.
              "src/platform/spreadsheet/**": { lines: 90 },
              // M2 phase 5: the pure billing engine (plan: at least 90 %).
              "src/modules/billing/engine/**": { lines: 95, branches: 90 },
              // M8 phase 6: the pure payroll engine (plan: at least 90 %).
              "src/modules/payroll/engine/**": { lines: 90, branches: 90 },
              // MTender tenders (ADR-095): process reading, matching rules, outcome.
              "src/modules/tenders/engine/**": { lines: 90 },
              // M3: the bank engine and the statement parsers (plan: at least 90 %).
              "src/modules/bank/engine/**": { lines: 90 },
              "src/integrations/bankfeed/**": { lines: 90 },
              // M4: the stage machine and the receipt rules (plan: at least 90 %).
              "src/modules/projects/engine/**": { lines: 90 },
              "src/modules/procurement/engine/**": { lines: 90 },
              // M6: the pipeline, offer pricing and milestone rules (plan: at least 90 %).
              "src/modules/sales/engine/**": { lines: 90 },
              // M7: aging, forecast and problem ranking (plan: at least 90 %).
              "src/modules/reporting/engine/**": { lines: 90 },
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
