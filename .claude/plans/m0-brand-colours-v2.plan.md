# M0 · Brand colours v2: strong contrast, brand-book look

Status: ready to implement. Requested by Max on 2026-12-11 after reviewing the v1 screenshots on `claude/m0-brand-colours`. Builds on [m0-brand-colours.plan.md](m0-brand-colours.plan.md) and ADR-035; work on the same branch.

## What Max saw and what he wants

v1 is "all white and black": the active nav item and avatar are pale cream (22% yellow), charts are still teal/blue/violet/pink, cards, inputs and secondary buttons almost vanish (borders 1.1–1.4:1), info badges are sky blue, and in dark mode the yellow "Aprobat" badge looks like the amber warnings.

The target is the brand book's "In use" page (Lift Yellow `#FFC20E`, Lift Black `#0B0B0C`, warm greys): **black frames, solid yellow for what is active or primary, warm grey page with white cards, bold Space Grotesk headings.** Yellow is either a solid fill with black on it, or absent: never pale.

## Step 1 · Dark chrome in both themes

The sidebar and the top bar are always black, like the van and the website header in the brand book.

- Put the `dark` class on the sidebar container and on the top bar container in `src/ui/layout/app-shell.tsx` (and the field layout's top bar in `field-layout.tsx`). Our `dark` variant is `&:where(.dark, .dark *)` and the dark tokens are on `.dark`, so every child (search box, role select, bell, user menu, collapse button) picks up the dark values with no per-component colours.
- Both chrome areas use `bg-bg` (dark = `#0b0b0c`); the sidebar's right edge and the top bar's bottom edge use `border-border`.
- Sidebar items: `text-text-muted` at rest, hover `bg-surface-hover text-text`. **Active item: `bg-primary-solid text-on-primary font-semibold`** (solid yellow, black label and icon), hover keeps it.
- The wordmark on the sidebar then renders white with yellow `.md` automatically (`text-text` + `text-primary` inside the dark scope).
- In the light theme only the content area is light. In the dark theme everything is dark, and chrome and content stay separated by the border.

## Step 2 · Tokens (`src/ui/theme/tokens.css`)

| Token | Light | Dark | Why |
|---|---|---|---|
| `--bg` | `#e9e7e0` | `#0b0b0c` | warm grey page like the brand book; white cards stand out |
| `--surface-muted` | `#f2f0ea` | unchanged | table stripes inside white cards |
| `--surface-hover` | `#f2f0ea` | `#1f2024` | |
| `--border` | `#c9c5b9` | `#2e3035` | card edges and dividers visible (1.7:1 against white, plus the bg step) |
| `--border-strong` | `#8a8b8d` | `#6b6c70` | inputs, checkboxes, secondary buttons: 3.4 / 3.5:1 (WCAG 1.4.11) |
| `--text-subtle` | `#5f6065` | unchanged | 5.1:1 on the new bg, 6.3:1 on white |
| `--primary-subtle` | `color-mix(in srgb, var(--brand-yellow) 35%, transparent)` | `color-mix(in srgb, var(--brand-yellow) 22%, transparent)` | selected table rows and bulk bar: visibly yellow |
| `--info` / `--info-subtle` | `#3a3d44` / `#ebe9e3` | `#d9d9d6` / `color-mix(in srgb, #d9d9d6 14%, transparent)` | info is neutral steel, no blue |
| `--chart-1` | `#0b0b0c` | `var(--brand-yellow)` | main series (Facturat, În funcțiune) |
| `--chart-2` | `var(--brand-yellow)` | `#f5f4ef` | second series (Încasat, Oprit) |
| `--chart-3` | `#8a8b8d` | `#8e8c85` | |
| `--chart-4` | `#8a5a00` | `#b8902a` | |
| `--chart-5` | `#d3d0c6` | `#4a4c52` | |
| **new** `--chart-stroke` | `#0b0b0c` | `#0b0b0c` | 1 px outline on every bar, donut segment and legend dot, so yellow and light grey meet 3:1 |
| `--chart-grid` | `#e4e2da` | `#2e3035` | |

Remove the teal `#0d9488`, the blues `#0466c8`/`#4d9be6`, violet and pink from the chart set. Success, warning, danger and idle keep their values. Expose `--chart-stroke` through `@theme inline` in `src/ui/theme/theme.css`.

Rule for semantic colours: success, warning, danger and idle text sits on white cards or on its own `-subtle` badge background, never directly on the warm page bg (there it is about 4.0:1).

## Step 3 · Components (class changes only)

| File | Change |
|---|---|
| `src/ui/primitives/avatar.tsx` | `bg-primary-solid text-on-primary` (solid yellow, black initials) |
| `src/ui/primitives/badge.tsx` | `primary` variant `bg-primary-solid text-on-primary`, so it can't be confused with the tinted amber `warning` badge |
| `src/ui/data/timeline.tsx` | `primary` icon `bg-primary-solid text-on-primary` |
| `src/ui/primitives/tabs.tsx` | active indicator `h-1 bg-primary-solid`; active tab label `font-semibold` |
| `src/ui/primitives/button.tsx` | keep `primary` yellow; `secondary` gets `border-border-strong` (now visible) |
| `src/ui/data/kpi-card.tsx` | white cards stay; the KPI value uses the display font (step 4) |
| `src/ui/charts/chart.tsx` / `adapter.tsx` | read `--chart-stroke` and pass `stroke` + `strokeWidth={1}` to every `Bar`, `Pie` cell and legend swatch |

## Step 4 · Display font: Space Grotesk

The brand book's headlines are Space Grotesk 700. Add it for headings only; Inter stays for everything else.

- Self-host with `@fontsource/space-grotesk` (OFL 1.1, latin + latin-ext; Max approves this dependency in this plan). Record it per FRONTEND-ARCHITECTURE section 9 and in `THIRD_PARTY_NOTICES.md`.
- Space Grotesk has no Cyrillic. Headings in `ru` use Inter 700 (`:lang(ru)` or the locale on `<html>`), so Russian never falls back to a system font. Check the Russian dashboard preview.
- New token `--font-display` in `fonts.css`/`theme.css`; apply it to `text-page-title`, `text-section-title`, `text-card-title` and `text-kpi` only, weight 700, tracking as today.

## Step 5 · Contrast (computed 2026-12-11)

| Pair | Ratio |
|---|---|
| Black on Lift Yellow (active nav, primary button, avatar, primary badge) | 12.2:1 |
| Black on primary-subtle light (≈ `#ffeaab`) | 16.5:1 |
| Text / muted / subtle on page bg `#e9e7e0` | 15.9 / 7.0 / 5.1:1 |
| Dark chrome text `#f5f4ef` / muted `#b4b2aa` on `#0b0b0c` | 17.9 / 9.3:1 |
| Input border `#8a8b8d` on white · dark `#6b6c70` on `#141518` | 3.4 · 3.5:1 |
| Info `#3a3d44` on `#ebe9e3` | ≈ 9:1 |
| Chart black on white · black stroke around yellow and light grey series | 19.7:1 |
| Chart `#8a5a00` on white · `#b8902a` on dark surface | 5.9 · 6.1:1 |
| Yellow on dark surface (dark chart-1, links, focus) | 11.3:1 |

Never: yellow text on light surfaces, white on yellow.

## Step 6 · Docs and screenshots (same PR)

- `docs/DESIGN-SYSTEM.md`: 1 (visual direction: dark chrome, solid yellow), 2.1 (new values, chart palette and stroke, semantic-on-bg rule), 2.2 (display font).
- `docs/DECISIONS.md`: amend ADR-035 with a dated "v2: strong contrast, dark chrome, display font" note.
- `docs/UI-COMPONENTS.md`: sidebar active state, avatar, badge `primary`, tabs, chart stroke.
- Regenerate all 13 images in `docs/screens/m0/` and the visual references.

## Step 7 · Verification

1. `pnpm lint && pnpm typecheck && pnpm test`.
2. `pnpm build:preview && pnpm test:e2e`: axe WCAG 2.2 AA on all nine screens, light and dark.
3. `pnpm test:visual`: review every diff by eye, then update the references.
4. Re-run the chart palette check for both themes; if a pair fails, change the lighter series, never black or yellow, and report it.
5. Look at dashboard, clients, client detail, finance (light and dark) and the component showcase next to the brand book's "In use" page. Pass when: chrome is black, the active nav item is solid yellow, charts are only black/yellow/grey/brown, cards and inputs are clearly outlined, and no blue appears outside the semantic colours.

Commit `fix(ui): brand-book contrast, dark chrome, brand chart palette` + `docs: ...`, run `/code-review`, push to `claude/m0-brand-colours`, update the PR.
