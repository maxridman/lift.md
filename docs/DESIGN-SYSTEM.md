# Design System

*Owner of: visual direction, design tokens (colour, typography, spacing, radius, borders, shadows, component heights, layout dimensions, breakpoints, motion), theming, page layouts, responsive behaviour and accessibility targets. Status: **TailAdmin free for Next.js is the base** ([ADR-019](DECISIONS.md#adr-019)); the library choices around it are in [ADR-029](DECISIONS.md#adr-029). Component APIs live in [UI-COMPONENTS.md](UI-COMPONENTS.md); code structure, forms and i18n mechanics live in [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md). The visual language is approved by Max at the end of Phase 3 ([ROADMAP.md](ROADMAP.md#phase-3-visual-approval)).*

## 1. Visual direction

A premium enterprise CRM/ERP interface in the spirit of Apple, Linear and Stripe (Max, 2026-12-11):

1. **Calm and dense.** Neutral backgrounds, subtle 1 px borders, high information density without clutter. Compact layouts for daily operational work.
2. **Structure over decoration.** Borders and spacing separate content; shadows only for floating layers (menus, dialogs, drawers). No gradients, no oversized cards, no decorative illustrations.
3. **Motion only for meaning.** Short transitions for state changes (open, close, expand); nothing animates on its own. `prefers-reduced-motion` turns motion off.
4. **Money and status are never ambiguous.** Amounts are right-aligned with tabular figures and currency; statuses always carry text, never colour alone.
5. **Consistent dimensions.** Every control, row and panel uses the size tokens in section 2; nothing is sized by hand.
6. **Light and dark.** Both themes are supported from Phase 2; light is the default; the user's choice is persisted.
7. **Brand-book look** ([ADR-035](DECISIONS.md#adr-035) v2): black frames, solid yellow for what is active or primary, a warm grey page with white cards, bold Space Grotesk headings. The sidebar, top bar and phone navigation are black in both themes ("dark chrome"); yellow is a solid fill with black on it, or absent, never a pale tint for navigation or identity.
8. **Office and field differ.** Desktop-first for office work; phone screens are designed separately for technicians (section 5), not shrunk.

## 2. Tokens

All tokens are CSS custom properties defined once in `src/ui/theme/tokens.css` (light values on `:root`, dark values on `.dark`) and exposed to Tailwind 4 through `@theme inline` in `src/ui/theme/theme.css`. Components use the semantic names below, never palette values, hex codes or pixel values. Raw values appear only in `tokens.css`, `brand.css`, `theme.css`, `fonts.css` (the font imports) and `flatpickr.css`; the token lint enforces this. Palette names in the tables (`gray-900`, `green-600`) are a reference for the literal values written in `tokens.css`, since Tailwind's default palette is reset. Changing a token changes every page; no page needs editing.

### 2.1 Colour

The lift.md identity ([ADR-035](DECISIONS.md#adr-035), replacing the blue accent of [ADR-031](DECISIONS.md#adr-031)): **Lift Yellow `#FFC20E`**, **Lift Black `#0B0B0C`** and warm greys. Since v2 (2026-12-11, strong contrast) both themes have black chrome and a solid yellow active item; the light content area is a warm grey page with white, clearly outlined cards. Brand values live only in `src/ui/theme/brand.css` (`--brand-yellow`, `--brand-yellow-hover`, `--brand-yellow-bright`, `--brand-ink`, `--brand-graphite`); `primary` tokens point at them.

**Colour rules**

1. Yellow is a **fill and highlight**, never text on a light surface (yellow on white is 1.6:1).
2. Anything on yellow is **Lift Black**, never white (white on yellow is 1.6:1).
3. Light theme: accent text, links and the focus ring are **black**; yellow is the fill of primary buttons, the active nav item, avatars, the `primary` badge and the active tab bar.
4. Dark theme: accent text, links and the focus ring are **yellow** on black and graphite surfaces. In both themes the active nav item is black on solid yellow (rule 5).
5. **Dark chrome.** The sidebar, the mobile sidebar sheet, the top bar (also in the field layout) and the phone bottom navigation carry the `dark` class, so every token inside them takes its dark value with no per-component colours. The active nav item is `bg-primary-solid text-on-primary font-semibold`. Menus and popovers opened from the chrome render in a portal and follow the page theme.
6. **Solid, not pale.** Avatar, the `primary` badge and the `primary` timeline icon are solid yellow with black content; `primary-subtle` (35% light, 22% dark) is left for selected table rows and the bulk bar.
7. **Semantic text on the page.** `success`, `warning`, `danger` and `idle` text sits on white cards or its own `-subtle` badge, never directly on the warm page `bg` (about 4.0:1 there).
8. Links do not rely on colour alone (in light they are the same black as text): inline links are underlined. Any state shown by colour uses `primary` (black in light, yellow in dark), not the yellow fill alone, so it stays above 3:1 against the surface: checked checkboxes, radios and switches carry a `primary` border, dot or ring (the switch thumb turns black), the unread dot and the selected calendar day's outline are `primary`. The active tab bar (v2) is 4 px of solid yellow over a 2 px `primary` underline, so it keeps 3:1 against the surface (the yellow alone is 1.6:1 on white), and the active label is semibold `text`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `primary` (text, links, focus ring, state outlines) | `#0B0B0C` | `#FFC20E` | accent on neutral surfaces |
| `primary-solid` / `primary-solid-hover` / `on-primary` | `#FFC20E` / `#E6AE00` / `#0B0B0C` | `#FFC20E` / `#FFD24D` / `#0B0B0C` | primary button fill and its label |
| `primary-subtle` | yellow at 35% | yellow at 22% | selected table rows, bulk bar, active filter chips |
| `emphasis` | `#0B0B0C` | `#F5F4EF` | strong neutral emphasis (renamed from `secondary` in M0; secondary buttons use `surface` + `border-strong`) |
| `bg` | `#E9E7E0` (warm grey) | `#0B0B0C` | page background behind white cards; chrome background in both themes |
| `surface` / `surface-raised` / `surface-muted` | `#FFFFFF` / `#FFFFFF` / `#F2F0EA` | `#141518` / `#1C1D21` / `#1C1D21` at 50% | cards, tables / menus, dialogs / table stripes |
| `surface-hover` | `#F2F0EA` | `#1F2024` | hover |
| `border` / `border-strong` | `#C9C5B9` / `#8A8B8D` | `#2E3035` / `#6B6C70` | card edges and dividers / inputs, checkboxes, radios, secondary buttons (3.4 and 3.5:1, WCAG 1.4.11); on hover, inputs and secondary buttons darken to `text-subtle` |
| `text` / `text-muted` / `text-subtle` | `#0B0B0C` / `#4A4B50` / `#5F6065` | `#F5F4EF` / `#B4B2AA` / `#8E8C85` | body / secondary / placeholders |
| `overlay` | black at 45% | black at 65% | behind dialogs and drawers |
| `success` | green-700 | green-500 | paid, confirmed, signed |
| `warning` | amber-700 | amber-400 | due soon, reported (unconfirmed), stale inputs |
| `danger` | red-700 | red-400 | overdue, rejected, negative amounts (text and icons) |
| `danger-solid` / `danger-solid-hover` | red-600 / red-700 | red-600 / red-700 | fill of destructive buttons behind white text (4.8:1) |
| `info` / `info-subtle` | `#3A3D44` / `#EBE9E3` | `#D9D9D6` / same at 14% | neutral steel, no blue: draft, in progress, uploaded |
| `idle` | orange-700 | orange-400 | elevator idle or stopped; a confirmed idle period uses the same tone with a check icon |
| `chart-1` to `chart-5` | `#0B0B0C`, `#FFC20E`, `#8A8B8D`, `#8A5A00`, `#D3D0C6` | `#FFC20E`, `#F5F4EF`, `#77756F`, `#B8902A`, `#66686E` | chart series in this fixed order, never cycled (at most 5 series): brand black, yellow, greys and brown only |
| `chart-stroke` | `#0B0B0C` | `#0B0B0C` | 1 px outline on every bar, donut segment, legend and tooltip swatch, and a 4 px casing under every line, so yellow and light grey keep a 3:1 edge on white |
| `chart-grid` | `#E4E2DA` | `#2E3035` | recessive grid lines |

**Contrast** (computed 2026-12-11, WCAG 2.x): Lift Black on Lift Yellow 12.2:1 (button label, active nav item, avatar, `primary` badge), on `#E6AE00` 9.8:1, on `#FFD24D` 13.7:1; black on light `primary-subtle` (about `#FFEAAB`) 16.5:1; `text`, `text-muted` and `text-subtle` on the page `bg` 15.9, 7.0 and 5.1:1, on white 19.7, 8.7 and 6.3:1; chrome text and muted on `#0B0B0C` 17.9 and 9.3:1; input border `#8A8B8D` on white 3.4:1, dark `#6B6C70` on `#141518` 3.5:1; `info` on `info-subtle` about 9:1; chart black on white 19.7:1, `#8A5A00` on white 5.9:1, `#B8902A` on the dark surface 6.1:1; yellow on the dark surface 11.3:1. White on yellow and yellow on white (1.6:1) are never used.

**Chart palette check** (dataviz validator, 2026-12-11, v2): colour-blind separation passes in both themes (worst adjacent pair ΔE 16.2 light, 16.6 dark) and so does the normal-vision floor (17.0 light, 18.0 dark). Dark `chart-3` was moved from `#8E8C85` to `#77756F` because it sat ΔE 11.8 from `chart-4` (below the floor of 15), and dark `chart-5` from `#4A4C52` (2.1:1) to `#66686E` (3.1:1) because the black outline is invisible on dark; black and yellow were not touched. The lightness-band and chroma-floor checks fail by design: the brand palette is black, yellow and greys, so several series are achromatic. In light, yellow and `#D3D0C6` are under 3:1 against white; relief comes from the black `chart-stroke` outline and line casing, the legend with values next to every multi-series chart and the table view. All dark series are 3:1 or better against the dark surface.

Each semantic colour also has a `-subtle` background (50 in light, 15% alpha in dark) for badges and alerts. Every text and background pair meets 4.5:1 (3:1 for large text, icons and borders of controls). The light semantic colours use the 700 shades because the 600 shades miss 4.5:1 on their `-subtle` badge backgrounds. Axe checks every preview screen in both themes in the e2e suite ([TESTING.md](TESTING.md)).

### 2.2 Typography

**Font: Inter Variable**, self-hosted from `@fontsource-variable/inter` (OFL 1.1) using its `opsz` + `wght` files for the `latin`, `latin-ext`, `cyrillic` and `cyrillic-ext` subsets, so Romanian (ă, â, î, ș, ț) and Russian render in one face. `font-optical-sizing: auto` is on; fonts load from our own origin only (no Google request at build or run time). TailAdmin's Outfit font has no Cyrillic and is removed. Statement PDFs keep Noto Sans ([ADR-013](DECISIONS.md#adr-013)).

**Display font: Space Grotesk 700** (v2, brand book headlines), self-hosted from `@fontsource/space-grotesk` (OFL 1.1), `latin` and `latin-ext` 700 files only. It is the `--font-display` token and applies to `text-page-title`, `text-section-title`, `text-card-title` and `text-kpi` only (one rule in `theme.css`, since Tailwind's `text-*` utilities cannot carry a font family); the wordmark uses it through `text-section-title`. Space Grotesk has no Cyrillic, so under `lang="ru"` those four sizes use Inter at the same weight and a Russian heading never mixes two faces.

Defined once as `--text-*` tokens with their line height, weight and tracking (Max, 2026-12-11):

| Token | Element | Size / line height (px) | Weight | Tracking |
|---|---|---|---|---|
| `text-page-title` | Page heading | 26 / 32 | 700 (display) | -0.02em |
| `text-section-title` | Section heading | 18 / 26 | 700 (display) | -0.01em |
| `text-card-title` | Card heading | 15 / 22 | 700 (display) | -0.01em |
| `text-body` | Body text | 14 / 20 | 400 | 0 |
| `text-nav` | Navigation | 13 / 20 | 500 | 0 |
| `text-table` | Table content | 13 / 18 | 400 | 0 |
| `text-table-head` | Table headers | 12 / 16 | 500 | 0 |
| `text-label` | Form labels | 13 / 18 | 500 | 0 |
| `text-secondary` | Secondary text | 12 / 16 | 400 | 0 |
| `text-kpi` | KPI values | 32 / 38 | 700 (display) | -0.02em |

- **Tabular numerals** (`font-variant-numeric: tabular-nums`) on money, quantities, dates in tables and KPIs; `MoneyText`, `DataTable` numeric columns and `KpiCard` apply it themselves.
- **Phone exception:** inputs use 16 px below `md` so iOS does not zoom on focus; everything else keeps the scale above.

### 2.3 Spacing, radius, borders, shadows

| Group | Tokens |
|---|---|
| Spacing | 4 px base scale (Tailwind default). `space-page-x` 16 (phone) / 24 (desktop); `space-card` 16; `space-section` 24; `space-field` 16 (between form fields); `space-inline` 8 (between buttons) |
| Radius | `radius-sm` 6 (badges, checkboxes); `radius-md` 8 (buttons, inputs, menus); `radius-lg` 12 (cards, dialogs, drawers); `radius-full` (avatars, pills). TailAdmin's 16 px cards become 12 |
| Borders | `border-width` 1 px everywhere; focus ring 2 px `primary` with 2 px offset |
| Shadows | `shadow-none` on cards and tables; `shadow-overlay` (one soft level) for menus, popovers, dialogs and drawers; `shadow-sticky` (hairline) under sticky table headers and the top bar on scroll |

### 2.4 Component heights and layout dimensions

| Token | Value (px) | Use |
|---|---|---|
| `h-control-sm` / `h-control-md` / `h-control-lg` | 32 / 36 / 40 | buttons, inputs, selects (md is the desktop default; lg on phones) |
| `h-row-compact` / `h-row-comfortable` | 32 / 44 | `DataTable` density modes |
| `h-touch` | 44 | minimum touch target below `md` |
| `h-topbar` | 56 | top navigation bar |
| `w-sidebar` / `w-sidebar-collapsed` | 256 / 72 | sidebar expanded / collapsed (icons only, tooltips on hover and focus) |
| `w-drawer-sm` / `w-drawer-md` | 400 / 560 | quick-edit drawers; full width below `md` |
| `w-content-max` | 1600 | maximum content width on very wide screens |
| `w-form-max` | 720 | single-column forms on dedicated pages |

### 2.5 Breakpoints

`sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536 (Tailwind defaults; TailAdmin's extra `2xsm` 375 and `xsm` 425 are kept for phone tweaks). The sidebar becomes an overlay drawer below `xl` and a bottom navigation bar below `md` on field layouts.

### 2.6 Motion

| Token | Value | Use |
|---|---|---|
| `duration-fast` | 120 ms | hover, focus, toggles |
| `duration-base` | 180 ms | menus, popovers, tabs, sidebar collapse |
| `duration-slow` | 240 ms | dialogs and drawers |
| `ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | all of the above |

Skeletons pulse gently; no other looping animation. All durations become 0 under `prefers-reduced-motion`.

### 2.7 Names of roles, types and statuses
Role names, types, kinds, statuses and permission groups are written with a capital letter at the start of every word, in all three languages ("Global Admin", "Head Of Servicing", "Șef Deservire", "Частично Оплачено"). Choice lists of them (selects, filters) are in alphabetical order of the translated label (`sortByLabel` from `@/ui`). Sentences, hints, permission names and options that read as phrases (e.g. idle-fee policies) keep sentence case and their given order. Decided by Max 2026-12-12 ([ADR-044](DECISIONS.md#adr-044)).

## 3. Themes

- `next-themes` replaces TailAdmin's theme context and toggles the `dark` class on `<html>` with no flash of the wrong theme; options are light, dark and system. The choice is a user preference ([FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#7-user-preferences)).
- Both themes use the same tokens; dark values are designed, not inverted. Charts read their colours from the tokens. Tailwind's default palette is reset in `theme.css`, so only tokens exist as utilities.

## 4. Page layouts

| Layout | Route group | Description |
|---|---|---|
| **App shell** | `[locale]/(app)` | `AppShell`: collapsible sidebar with grouped module navigation, top bar (breadcrumbs, global search, notifications, theme and language, user menu), contextual page actions in `PageHeader`, main content area. Navigation and actions are filtered by the user's permissions. |
| **Auth** | `[locale]/(auth)` | Centred card: login, 2FA, password set and reset. Shows lift.md's phone number (logged-out QR scans land here). No elevator data. |
| **Field (mobile)** | `[locale]/(app)/m/*` | No sidebar; top bar with back and the elevator code; single column; primary actions as full-width buttons in a sticky bottom bar; bottom navigation for the few field destinations. Used by the QR elevator page. |
| **List page** | any | `PageHeader` (title, primary action), `FilterBar`, then `DataTable`; a bulk-action bar appears when rows are selected. |
| **Detail page** | any | `PageHeader` with `StatusBadge` and actions, a summary grid, then `Tabs` (details, history, files, audit). |
| **Quick edit** | any | `Drawer` from the right with a short form; used for simple entities and single fields. |
| **Workflow page** | any | Dedicated page for complex flows (billing period review, import, onboarding), with a stepper or checklist and a sticky action bar. |
| **Print** | Gotenberg templates | Statements and QR label sheets; A4; outside the app shell. |

## 5. Responsive behaviour

Desktop-first for office work. Phone screens are designed per workflow for technicians, service engineers and installers: navigation, actions, forms and data change shape, not just size.

| Screen | Desktop (`xl`+) | Tablet (`md`–`lg`) | Phone (< `md`) |
|---|---|---|---|
| Registers, statements, receivables | full `DataTable`, sticky header, column controls | fewer default columns, sidebar as overlay | card list (`DataTable` card mode), filters in a bottom sheet, search first |
| Billing review and approval | table with side-panel diff | table, diff in a drawer | read-only summary; approval not offered on phones |
| Idle periods, spare parts, visits | table | table | card list and full-screen form |
| QR elevator page | works, designed for phones | same | primary target: status, history, sticky actions, camera capture |
| Dashboards | KPI row + charts grid | 2 columns | 1 column, KPIs first, charts simplified |
| Admin (users, permissions) | matrix table | horizontal scroll | read-only |

Webview rules: no hover-only interactions, no `window.open` popups, file inputs use `accept` and `capture` for the camera.

## 6. Accessibility

Target WCAG 2.2 AA: semantic HTML first; every input has a visible label; visible focus on every interactive element; full keyboard use including tables, dialogs, drawers and boards; colour is never the only signal; `aria-live` for toasts and async results; errors linked with `aria-describedby`; minimum target size 24 × 24 px (44 × 44 on phones); `prefers-reduced-motion` respected. axe runs on `/ui-preview` and on the critical journeys ([TESTING.md](TESTING.md#5-critical-e2e-journeys)).

## 7. TailAdmin adoption plan

TailAdmin free for Next.js v2.5.2 (MIT) runs Next.js 16, React 19, Tailwind 4, `@base-ui/react` primitives with `cva`, TanStack Table v9, react-hook-form + Zod and next-intl, the same base as lift.md. Adoption happens in Phase 1 and 2:

1. **Copy** its `components/ui/*` primitives, layout (sidebar, header, backdrop), theme and sidebar contexts, `hooks/use-mobile.ts`, form elements, table, modal, dropdown, alert, badge, avatar, pagination, the flatpickr date picker and `utils/cn` into `src/ui/`. Keep the MIT notice in `src/ui/LICENSE-tailadmin`; the copied version and each file's origin are recorded in [UI-COMPONENTS.md](UI-COMPONENTS.md) and the Phase 1 spike ADR.
2. **Restyle** through tokens (section 2): map its colours, radii and font to the semantic tokens; replace Outfit with Inter Variable; replace its SVG icons (and the `@svgr/webpack` loader) with Lucide; replace its theme context with `next-themes` ([ADR-029](DECISIONS.md#adr-029)).
3. **Remove** demo dashboards and pages (ecommerce, chat, email, support, maps, carousels, alternative layouts), sample data, images, its sample locales (en, ar, es, de; our messages replace them), RTL support, and the dependencies only they use (`jsvectormap`, `swiper`, `simplebar-react`, `react-resizable-panels`, `@fullcalendar/*` until a calendar workflow needs it, `react-dnd` (replaced by dnd-kit, [ADR-032](DECISIONS.md#adr-032)), and ApexCharts (replaced by Recharts, [ADR-029](DECISIONS.md#adr-029)); `react-dropzone` and `input-otp` return with uploads and 2FA).
4. **Keep compatible with TailAdmin Pro:** don't rename its primitive props or `cva` variant names, keep its file layout under `src/ui/primitives/` and keep our additions in separate files, so a Pro component can be dropped in and restyled through the same tokens.
5. **Build** the lift.md components ([UI-COMPONENTS.md](UI-COMPONENTS.md)) by composing the copied primitives. No other UI framework is added without Max's approval.
6. Later template releases are reviewed by hand; there is no automatic upgrade path.
