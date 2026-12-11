# M0 · Brand colours: yellow and black, with a branded dark theme

Status: ready to implement. Requested by Max on 2026-12-11. Supersedes the accent colour in [ADR-031](../../docs/DECISIONS.md#adr-031); the logo itself stays the temporary text logo until Max picks the final mark.

## Goal

Replace the blue accent `#0466C8` and the cool Tailwind greys with the lift.md identity: **Lift Yellow `#FFC20E`, Lift Black `#0B0B0C` and warm greys**, in both themes. The light theme stays calm and mostly neutral; the dark theme becomes the branded "black and yellow" look. Every page changes through tokens only: no component or page should need a colour edit.

## Scope

- In: `src/ui/theme/brand.css`, `src/ui/theme/tokens.css`, `src/app/icon.svg`, `src/ui/brand/brand-logo.tsx` (only if needed, see step 4), docs, tests and the M0 review screenshots.
- Out: a new logo mark (Max is still choosing), new components, layout or spacing changes, the semantic status colours except where noted.

## Colour rules (put these in DESIGN-SYSTEM.md 2.1)

1. Yellow is a **fill and highlight**, never text on a light surface: yellow on white is 1.6:1.
2. Anything on yellow is **Lift Black**, never white (white on yellow is 1.6:1).
3. Light theme: accent text, links, focus ring and the selected nav label are **black**; yellow appears as the primary button fill, the selected-item background and highlights.
4. Dark theme: accent text, links, focus ring and the selected nav label are **yellow** on black and graphite surfaces.
5. Links must not rely on colour alone (in light they are the same black as text): keep or add an underline for inline links.

## Step 1 · `src/ui/theme/brand.css`

Replace the file body with:

```css
/* Brand identity (ADR-031, colours updated by ADR-035 on 2026-12-11). */
:root {
  --brand-yellow: #ffc20e;        /* Lift Yellow: fills, highlights, dark-theme accent */
  --brand-yellow-hover: #e6ae00;  /* light theme: hover/pressed on yellow fills */
  --brand-yellow-bright: #ffd24d; /* dark theme: hover/pressed on yellow fills */
  --brand-ink: #0b0b0c;           /* Lift Black: text on yellow, light-theme accent text */
  --brand-graphite: #2a2c31;      /* light-theme chart series 1 */
}
```

Remove `--brand-400/450/500/600` and update every reference to them in `tokens.css`.

## Step 2 · `src/ui/theme/tokens.css`

Change only the values below; leave every other token as it is.

| Token | Light | Dark |
|---|---|---|
| `--primary` | `var(--brand-ink)` | `var(--brand-yellow)` |
| `--primary-solid` | `var(--brand-yellow)` | `var(--brand-yellow)` |
| `--primary-solid-hover` | `var(--brand-yellow-hover)` | `var(--brand-yellow-bright)` |
| `--on-primary` | `var(--brand-ink)` | `var(--brand-ink)` |
| `--primary-subtle` | `color-mix(in srgb, var(--brand-yellow) 22%, transparent)` | `color-mix(in srgb, var(--brand-yellow) 14%, transparent)` |
| `--emphasis` | `#0b0b0c` | `#f5f4ef` |
| `--bg` | `#f7f6f2` | `#0b0b0c` |
| `--surface` | `#ffffff` | `#141518` |
| `--surface-raised` | `#ffffff` | `#1c1d21` |
| `--surface-muted` | `#f7f6f2` | `color-mix(in srgb, #1c1d21 50%, transparent)` |
| `--surface-hover` | `#efeee9` | `#1f2024` |
| `--border` | `#e4e2da` | `#26272b` |
| `--border-strong` | `#d3d0c6` | `#3a3d44` |
| `--text` | `#0b0b0c` | `#f5f4ef` |
| `--text-muted` | `#4a4b50` | `#b4b2aa` |
| `--text-subtle` | `#6b6c70` | `#8e8c85` |
| `--overlay` | `rgb(11 11 12 / 0.45)` | `rgb(0 0 0 / 0.65)` |
| `--chart-1` | `var(--brand-graphite)` | `var(--brand-yellow)` |
| `--chart-3` | `#0466c8` (the freed old blue; amber sat too close to yellow) | `#4d9be6` |
| `--chart-grid` | `#e4e2da` | `#26272b` |
| `--elev-sticky` | `0 1px 0 0 #e4e2da` | `0 1px 0 0 #26272b` |

Keep the shadows' structure; in dark mode they may stay as they are. Semantic colours (success, warning, danger, info, idle) keep their current values, except for the open question below.

### Contrast (computed 2026-12-11, WCAG 2.x)

| Pair | Ratio | Use |
|---|---|---|
| Lift Black on Lift Yellow | 12.2:1 | primary button label |
| Lift Black on yellow hover `#e6ae00` | 9.8:1 | hovered button |
| Lift Black on light primary-subtle (≈ `#fff2ca`) | 17.6:1 | selected row / nav item |
| Lift Black on bg `#f7f6f2` | 18.2:1 | body text |
| text-muted `#4a4b50` on white / bg | 8.7 / 8.1:1 | secondary text |
| text-subtle `#6b6c70` on white / bg | 5.2 / 4.9:1 | placeholders, hints |
| graphite `#2a2c31` on white | 14.0:1 | chart series 1 |
| Lift Yellow on dark bg / surface | 12.2 / 11.3:1 | dark accent text, links, focus |
| Lift Yellow on dark primary-subtle (≈ `#352d17`) | 8.4:1 | dark selected item |
| Lift Black on `#ffd24d` | 13.7:1 | dark hovered button |
| `#f5f4ef` / `#b4b2aa` / `#8e8c85` on dark surface | 16.6 / 8.6 / 5.4:1 | dark text, muted, subtle |
| White on yellow · yellow on white | 1.6:1 | **never used** |

Border contrast is unchanged from today (the light borders were already below 3:1, like Tailwind gray-200/300); don't treat that as a regression.

## Step 3 · Favicon

In `src/app/icon.svg` change the tile `fill="#0466C8"` to `#FFC20E` and the "L" stroke `#fff` to `#0B0B0C`; keep the shape. Also replace `#0466C8` mentions in `docs/PROGRESS.md` (step 6).

## Step 4 · Logo component

`BrandLogo` already reads tokens: `.md` uses `text-primary` (black in light, yellow in dark) and the collapsed mark uses `bg-primary-solid` + `text-on-primary` (yellow square, black letter). Verify both themes in `/ui-preview`; change the component only if something looks wrong. Do not add a new logo mark yet.

## Step 5 · Dark theme

The dark theme already exists (`next-themes`, toggle in the user menu, persisted as `ui-theme`). This step makes it branded:

1. Apply the dark column of step 2.
2. Check every `/ui-preview` screen in dark: sidebar, top bar, tables (stripes, hover, sticky header), drawers, dialogs, menus, form controls (including flatpickr in `src/ui/theme/flatpickr.css`), charts, badges, toasts, the phone field view.
3. Fix anything that hard-codes a light assumption by using tokens, never per-component colours.
4. Keep the default theme `light` and the light/dark/system choice, unless Max answers the open question below.

## Step 6 · Docs (same PR)

- `docs/DESIGN-SYSTEM.md` 2.1: new token table (light and dark), the colour rules above, the contrast lines; drop the `#0466C8` text.
- `docs/DECISIONS.md`: add **ADR-035 · Brand colours: yellow and black** (accepted by Max, 2026-12-11) with the values and reasons; mark the colour part of ADR-031 as superseded (don't rewrite ADR-031).
- `docs/PROGRESS.md`: note the change and that the M0 screenshots were regenerated.
- `docs/screens/m0/`: regenerate all 13 screenshots from `/ro/ui-preview` with `pnpm dev:preview` (same names, 1440 px at 2x, `extra-finance-dark.png` in dark); update the README date.

## Step 7 · Verification

1. `pnpm lint && pnpm typecheck && pnpm test` (includes the CSS token guard).
2. `pnpm build:preview && pnpm test:e2e`: axe WCAG 2.2 AA must pass on all nine screens in light and dark.
3. `pnpm test:visual`: review every diff by eye, then update the references in `tests/visual/`.
4. Re-run the chart palette check described in DESIGN-SYSTEM 2.1 (lightness band, chroma, colour-blind separation) for both chart sets; if it fails, report and propose a fix rather than guessing.
5. Manual: primary button, selected nav item, focus ring, links, checkbox and switch, charts and badges in both themes.

Work on a branch from the current M0 branch, commit as `feat(ui): yellow and black brand colours and branded dark theme` plus `docs: ...`, run `/code-review`, and open a PR. Never push to `main`.

## Open questions for Max (use the default if no answer)

1. **Dark-theme warning colour.** Today's dark `warning` `#fbbf24` is almost identical to Lift Yellow (1.03:1), so a warning badge can look like a brand highlight. Default: keep it and rely on the icon and label that every status already carries; alternative: move dark `warning` to orange and `idle` to another hue.
2. **Default theme.** Default: `light`. Alternative: `system`, or `dark` as the branded default.
