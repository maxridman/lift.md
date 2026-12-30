import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import boundaries from "eslint-plugin-boundaries";

import noRawDesignValues from "./tools/eslint-rules/no-raw-design-values.mjs";

/**
 * Layers and import rules: docs/FRONTEND-ARCHITECTURE.md section 1.
 * `@/ui` (src/ui/index.ts) is the only UI entry point for features and routes.
 */
const elements = [
  { type: "ui-index", pattern: "src/ui/index.ts" },
  { type: "ui-theme", pattern: ["src/ui/theme", "src/ui/lib", "src/ui/brand"] },
  { type: "ui-primitives", pattern: "src/ui/primitives" },
  { type: "ui-charts", pattern: "src/ui/charts" },
  { type: "ui-layout", pattern: "src/ui/layout" },
  { type: "ui-shared", pattern: ["src/ui/data", "src/ui/forms", "src/ui/patterns"] },
  { type: "i18n", pattern: "src/i18n" },
  { type: "platform", pattern: "src/platform" },
  { type: "modules", pattern: "src/modules/*", capture: ["module"] },
  { type: "dev", pattern: "src/dev" },
  { type: "app-preview", pattern: "src/app/**/ui-preview" },
  { type: "app", pattern: "src/app" },
  { type: "proxy", pattern: "src/proxy.ts" },
  { type: "integrations", pattern: "src/integrations/*", capture: ["integration"] },
  { type: "composition", pattern: "src/composition" },
  { type: "worker", pattern: "src/worker" },
  { type: "voice", pattern: "src/voice" },
];

const ui = (types) => ({ to: { element: { types } } });

const config = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
      "tests/lint/fixtures/**",
      // pdf.js worker copied from the package at build (ADR-078).
      "public/pdf/**",
      // The public website is its own package with its own checks (ADR-075).
      "website/**",
    ],
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { boundaries, lift: { rules: { "no-raw-design-values": noRawDesignValues } } },
    settings: {
      "boundaries/elements": elements,
      "boundaries/include": ["src/**/*"],
      "import/resolver": { typescript: { alwaysTryTypes: true } },
    },
    rules: {
      "lift/no-raw-design-values": "error",
      "react/no-danger": "error",
      "boundaries/dependencies": [
        2,
        {
          default: "disallow",
          policies: [
            { from: { element: { type: "ui-theme" } }, allow: ui(["ui-theme"]) },
            {
              from: { element: { type: "ui-primitives" } },
              allow: ui(["ui-theme", "ui-primitives"]),
            },
            {
              from: { element: { type: "ui-charts" } },
              allow: ui(["ui-theme", "ui-primitives", "ui-charts", "platform"]),
            },
            {
              from: { element: { type: "ui-layout" } },
              allow: ui(["ui-theme", "ui-primitives", "ui-layout", "platform", "i18n"]),
            },
            {
              from: { element: { type: "ui-shared" } },
              allow: ui([
                "ui-theme",
                "ui-primitives",
                "ui-charts",
                "ui-layout",
                "ui-shared",
                "platform",
                "i18n",
              ]),
            },
            {
              from: { element: { type: "ui-index" } },
              allow: ui(["ui-theme", "ui-primitives", "ui-charts", "ui-layout", "ui-shared"]),
            },
            { from: { element: { type: "i18n" } }, allow: ui(["i18n"]) },
            { from: { element: { type: "platform" } }, allow: ui(["platform"]) },
            {
              from: { element: { type: "modules" } },
              allow: ui(["modules", "platform", "ui-index", "i18n"]),
            },
            {
              from: { element: { type: "app" } },
              // The web process's composition root, as the worker is for its own.
              allow: ui([
                "app",
                "ui-index",
                "ui-theme",
                "platform",
                "modules",
                "i18n",
                "composition",
              ]),
            },
            {
              from: { element: { type: "app-preview" } },
              allow: ui([
                "app",
                "app-preview",
                "ui-index",
                "ui-theme",
                "platform",
                "modules",
                "i18n",
                "dev",
              ]),
            },
            {
              from: { element: { type: "dev" } },
              allow: ui(["dev", "ui-index", "ui-theme", "platform", "i18n", "modules"]),
            },
            { from: { element: { type: "proxy" } }, allow: ui(["i18n", "platform"]) },
            // Adapters import nothing from modules; only composition imports adapters.
            { from: { element: { type: "integrations" } }, allow: ui(["platform"]) },
            {
              from: { element: { type: "composition" } },
              allow: ui(["integrations", "modules", "platform"]),
            },
            {
              from: { element: { type: "worker" } },
              allow: ui(["worker", "composition", "modules", "platform"]),
            },
            {
              from: { element: { type: "voice" } },
              allow: ui(["voice", "composition", "modules", "platform"]),
            },
          ],
        },
      ],
    },
  },
  {
    // Tests may reach into the layer under test.
    files: ["src/**/*.test.{ts,tsx}"],
    rules: { "boundaries/dependencies": "off" },
  },
  {
    // Only the chart adapter may import the chart library (UI-COMPONENTS 2). Icons come from
    // Lucide only (ADR-029): screens may import Lucide glyphs to pass to Icon or Button, but no
    // other icon set.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/ui/charts/adapter.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "recharts", message: "Import charts from @/ui (Chart wrapper)." }],
          patterns: [
            {
              group: [
                "react-icons",
                "react-icons/*",
                "@heroicons/*",
                "@tabler/icons*",
                "@phosphor-icons/*",
                "@radix-ui/react-icons",
                "@fortawesome/*",
              ],
              message: "Icons come from Lucide only (ADR-029), rendered through Icon from @/ui.",
            },
          ],
        },
      ],
    },
  },
  {
    // The billing, bank, sales, reporting and payroll engines are pure (ARCHITECTURE section 5,
    // ADR-057, ADR-059, ADR-060, ADR-061): no I/O, no database, no clock, no randomness. Only
    // module files, the hash and the shared pure helpers of platform/money/arith and
    // platform/calc (canonical JSON, civil days), themselves held to the same rules.
    files: [
      "src/platform/calc/**/*.ts",
      "src/modules/payroll/engine/**/*.ts",
      "src/modules/billing/engine/**/*.ts",
      "src/modules/bank/engine/**/*.ts",
      "src/modules/sales/engine/**/*.ts",
      "src/modules/reporting/engine/**/*.ts",
      "src/modules/mail/engine/**/*.ts",
    ],
    ignores: [
      "src/platform/calc/**/*.test.ts",
      "src/modules/payroll/engine/**/*.test.ts",
      "src/modules/billing/engine/**/*.test.ts",
      "src/modules/bank/engine/**/*.test.ts",
      "src/modules/sales/engine/**/*.test.ts",
      "src/modules/reporting/engine/**/*.test.ts",
      "src/modules/mail/engine/**/*.test.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^(?!\\.{1,2}/|node:crypto$|@/platform/money/arith$|@/platform/calc/(canonical|days)$)",
              message: "The engines are pure: import only module files (and node:crypto).",
            },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "Date", message: "The engine has no clock: dates come in the input." },
        { name: "fetch", message: "The engine does no I/O." },
        { name: "process", message: "The engine reads no environment." },
        { name: "setTimeout", message: "The engine is synchronous." },
        { name: "Intl", message: "Formatting belongs to the UI or the PDF." },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "The engine is deterministic." },
      ],
    },
  },
];
export default config;
