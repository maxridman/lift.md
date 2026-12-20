import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Grey & Blue scheme (ADR-050, docs/DESIGN-SYSTEM.md 2.1): spec values and
 * WCAG 2.2 contrast in both themes, read from the real token files.
 */
type Vars = Record<string, string>;

const read = (file: string) => readFileSync(path.join("src", "ui", "theme", file), "utf8");

function block(source: string, selector: string): Vars {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(source);
  if (!match?.[1]) throw new Error(`no block ${selector}`);
  const body = match[1].replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]),
  );
}

const brandCss = read("brand.css");
const tokensCss = read("tokens.css");
const nestedDark = block(tokensCss, ".dark");

const light: Vars = { ...block(brandCss, ":root"), ...block(tokensCss, ":root") };
const dark: Vars = { ...light, ...block(tokensCss, ":root.dark"), ...nestedDark };
/** Light theme chrome: the root's steel background with the nested dark tokens on it. */
const chromeLight: Vars = {
  ...dark,
  "--chrome-sidebar": light["--chrome-sidebar"]!,
  "--chrome-topbar": light["--chrome-topbar"]!,
};

function hex(vars: Vars, token: string, depth = 0): string {
  if (token.startsWith("#")) return token.toLowerCase();
  const value = vars[token];
  if (value === undefined || depth > 5) throw new Error(`unresolved ${token}`);
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return hex(vars, ref[1]!, depth + 1);
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${token} is not a hex colour: ${value}`);
  return value.toLowerCase();
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(vars: Vars, fg: string, bg: string): number {
  const a = luminance(hex(vars, fg));
  const b = luminance(hex(vars, bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const TEXT = 4.5;
const NON_TEXT = 3;
const STATUSES = ["success", "warning", "danger", "info", "idle", "stationary"] as const;

describe.each([
  ["light", light],
  ["dark", dark],
])("Grey & Blue tokens, %s theme", (_name, vars) => {
  it.each<[string, string]>([
    ["--text", "--surface"],
    ["--text", "--bg"],
    ["--text", "--primary-subtle"],
    ["--text-muted", "--surface"],
    ["--text-muted", "--bg"],
    ["--text-subtle", "--surface"],
    ["--text-subtle", "--surface-muted"],
    ["--text-subtle", "--bg"],
    ["--primary", "--surface"],
    ["--primary", "--bg"],
    ["--on-primary", "--primary-solid"],
    ["--on-primary", "--primary-solid-hover"],
    ["#ffffff", "--danger-solid"],
    ["#ffffff", "--danger-solid-hover"],
    ["--on-stationary-solid", "--stationary-solid"],
    ...STATUSES.flatMap((s): [string, string][] => [
      [`--${s}`, `--${s}-subtle`],
      [`--${s}`, "--surface"],
    ]),
  ])("text %s on %s meets 4.5:1", (fg, bg) => {
    expect(contrast(vars, fg, bg)).toBeGreaterThanOrEqual(TEXT);
  });

  it.each<[string, string]>([
    ["--border-strong", "--surface"],
    ["--stationary-solid", "--surface"],
    ...[1, 2, 3, 4, 5].map((n): [string, string] => [`--chart-${n}`, "--surface"]),
  ])("control or series %s on %s meets 3:1", (fg, bg) => {
    expect(contrast(vars, fg, bg)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it("makes a billed stopped day (yellow) visible on cards: its fill or its ring meets 3:1", () => {
    const fill = contrast(vars, "--stop-billed", "--surface");
    const ring = contrast(vars, "--warning", "--stop-billed");
    expect(Math.max(fill, ring)).toBeGreaterThanOrEqual(NON_TEXT);
    expect(contrast(vars, "--stop-billed", "--danger-solid")).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it("separates chart fills with the card colour", () => {
    expect(hex(vars, "--chart-stroke")).toBe(hex(vars, "--surface"));
  });

  it("puts white on every blue fill", () => {
    expect(hex(vars, "--on-primary")).toBe("#ffffff");
  });
});

describe("Grey & Blue chrome", () => {
  it("is steel in light; black sidebar and card-grey top bar in dark", () => {
    expect([hex(light, "--chrome-sidebar"), hex(light, "--chrome-topbar")]).toEqual([
      "#2b2f36",
      "#2b2f36",
    ]);
    expect([hex(dark, "--chrome-sidebar"), hex(dark, "--chrome-topbar")]).toEqual([
      "#000000",
      "#272a2f",
    ]);
  });

  it("is never redefined inside the nested .dark scope the chrome carries", () => {
    expect(nestedDark["--chrome-sidebar"]).toBeUndefined();
    expect(nestedDark["--chrome-topbar"]).toBeUndefined();
  });

  it.each([
    ["light", chromeLight],
    ["dark", dark],
  ])("keeps nav text, links and focus readable in %s", (_name, vars) => {
    for (const bg of ["--chrome-sidebar", "--chrome-topbar"]) {
      expect(contrast(vars, "--text", bg)).toBeGreaterThanOrEqual(TEXT);
      expect(contrast(vars, "--text-muted", bg)).toBeGreaterThanOrEqual(TEXT);
      expect(contrast(vars, "--primary", bg)).toBeGreaterThanOrEqual(NON_TEXT);
    }
  });
});

describe("Grey & Blue spec values (docs/COLOUR-SCHEME-GREY-BLUE.md)", () => {
  it("matches the core colours in both themes", () => {
    const tokens = [
      "--bg",
      "--surface",
      "--surface-raised",
      "--primary-solid",
      "--primary-solid-hover",
      "--primary",
      "--primary-subtle",
      "--text",
      "--text-muted",
      "--text-subtle",
      "--border",
      "--border-strong",
      "--surface-muted",
      "--surface-hover",
    ];
    expect(Object.fromEntries(tokens.map((t) => [t, [hex(light, t), hex(dark, t)]]))).toEqual({
      "--bg": ["#ececea", "#1e2125"],
      "--surface": ["#ffffff", "#272a2f"],
      "--surface-raised": ["#ffffff", "#30343a"],
      "--primary-solid": ["#1f4fb8", "#3a68d8"],
      "--primary-solid-hover": ["#183f94", "#2f5bc4"],
      "--primary": ["#1f4fb8", "#8eb0ff"],
      "--primary-subtle": ["#e8eefb", "#25324f"],
      "--text": ["#16181b", "#ededee"],
      "--text-muted": ["#53575e", "#b0b3b9"],
      "--text-subtle": ["#62666d", "#9a9ea5"],
      "--border": ["#d3d3cf", "#3a3e45"],
      "--border-strong": ["#83878e", "#757a82"],
      "--surface-muted": ["#f2f2f0", "#2e3136"],
      "--surface-hover": ["#e6e6e3", "#353940"],
    });
  });

  it("keeps the chart series in the fixed order", () => {
    const series = [1, 2, 3, 4, 5].map((n) => `--chart-${n}`);
    expect(series.map((t) => hex(light, t))).toEqual([
      "#1f4fb8",
      "#0e8a8a",
      "#5e86e3",
      "#16181b",
      "#83878e",
    ]);
    expect(series.map((t) => hex(dark, t))).toEqual([
      "#6e95f5",
      "#2bb3a8",
      "#a3bbf2",
      "#ededee",
      "#9a9ea5",
    ]);
  });
});
