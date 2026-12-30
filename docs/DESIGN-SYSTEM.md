# Design System

*Owner of: visual direction, design tokens (colour, typography, spacing, radius, borders, shadows, component heights, layout dimensions, breakpoints, motion), theming, page layouts, responsive behaviour and accessibility targets. Status: **TailAdmin free for Next.js is the base** ([ADR-019](DECISIONS.md#adr-019)); the library choices around it are in [ADR-029](DECISIONS.md#adr-029). Component APIs live in [UI-COMPONENTS.md](UI-COMPONENTS.md); code structure, forms and i18n mechanics live in [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md). The visual language is approved by Max at the end of Phase 3 ([ROADMAP.md](ROADMAP.md#phase-3-visual-approval)).*

## 1. Visual direction

A premium enterprise CRM/ERP interface in the spirit of Apple, Linear and Stripe (Max, 2026-12-11):

1. **Calm and dense.** Neutral backgrounds, subtle 1 px borders, high information density without clutter. Compact layouts for daily operational work.
2. **Structure over decoration.** Borders and spacing separate content; shadows only for floating layers (menus, dialogs, drawers). No gradients, no oversized cards, no decorative illustrations.
3. **Motion only for meaning.** Short transitions for state changes (open, close, expand); nothing animates on its own, except the AI assistant's button (section 2.6). `prefers-reduced-motion` turns motion off.
4. **Money and status are never ambiguous.** Amounts are right-aligned with tabular figures and currency; statuses always carry text, never colour alone.
5. **Consistent dimensions.** Every control, row and panel uses the size tokens in section 2; nothing is sized by hand.
6. **Light and dark.** Both themes are supported from Phase 2; light is the default; the user's choice is persisted.
7. **Grey & Blue** ([ADR-050](DECISIONS.md#adr-050), replacing the yellow and black of [ADR-035](DECISIONS.md#adr-035)): an industrial steel-grey frame, a concrete-grey page with white cards, and one blue for everything you can act on. Dark is industrial grey, not black; only the left navigation bar and the phone's bottom navigation are black. Headings stay bold Space Grotesk (ADR-035 v2).
8. **Office and field differ.** Desktop-first for office work; phone screens are designed separately for technicians (section 5), not shrunk.

## 2. Tokens

All tokens are CSS custom properties defined once in `src/ui/theme/tokens.css` (light values on `:root`, dark values on `.dark`) and exposed to Tailwind 4 through `@theme inline` in `src/ui/theme/theme.css`. Components use the semantic names below, never palette values, hex codes or pixel values. Raw values appear only in `tokens.css`, `brand.css`, `theme.css`, `fonts.css` (the font imports) and `flatpickr.css`; the token lint enforces this. Palette names in the tables (`gray-900`, `green-600`) are a reference for the literal values written in `tokens.css`, since Tailwind's default palette is reset. Changing a token changes every page; no page needs editing.

### 2.1 Colour

The lift.md identity is **Grey & Blue** ([ADR-050](DECISIONS.md#adr-050), 2026-12-12, from Max's [COLOUR-SCHEME-GREY-BLUE.md](COLOUR-SCHEME-GREY-BLUE.md); it replaces the yellow and black of [ADR-035](DECISIONS.md#adr-035), which replaced the blue of [ADR-031](DECISIONS.md#adr-031)). Brand values live only in `src/ui/theme/brand.css` (`--brand-blue`, `--brand-blue-hover`, `--brand-blue-dark`, `--brand-blue-dark-hover`, `--brand-blue-text-dark`, `--brand-steel`, `--brand-ink`, `--brand-black`, `--brand-industrial`); tokens point at them. `tests/tokens/brand-contrast.test.ts` checks the values and the main contrast pairs below from the real token files.

**Colour rules**

1. **Blue means "you can click this":** buttons, links, the active nav item, avatars, checked controls and focus. Never decoration.
2. **In dark, text-blue and button-blue differ.** `primary` (links, focus ring, selected outlines, the tab line) is `#8EB0FF`; filled buttons (`primary-solid`) are `#3A68D8`.
3. **Always white on blue fills**, in both themes (`on-primary` is white).
4. **Info is teal, not blue**, so an information banner never looks like a button.
5. **Chrome.** The sidebar, the mobile sidebar sheet, the top bar (also in the field layout) and the phone bottom navigation carry the `dark` class, so every token inside them takes its dark value. Their backgrounds come from `chrome-sidebar` and `chrome-topbar`, which are set only on `:root` and `:root.dark` (never on the nested `.dark`), so they follow the page theme: steel `#2B2F36` for both in light; black sidebar and phone navigation, card-grey `#272A2F` top bar in dark. Only the left navigation bar is black. Menus and popovers opened from the chrome render in a portal and follow the page theme.
6. **Inline links are underlined**, so they don't rely on colour alone.
7. **The selected tab** is a 2 px `primary` line under a semibold `text` label.
8. **Statuses** always carry an icon and a label; colour is never the only signal. Each status text passes 4.5:1 on its own `-subtle` background and on cards.

| Token | Light | Dark | Use |
|---|---|---|---|
| `primary` | `#1F4FB8` | `#8EB0FF` | links, focus ring, selected outlines, tab line, checked-control borders |
| `primary-solid` / `primary-solid-hover` / `on-primary` | `#1F4FB8` / `#183F94` / white | `#3A68D8` / `#2F5BC4` / white | buttons, active nav item, avatars, `primary` badge, checked controls |
| `primary-subtle` | `#E8EEFB` | `#25324F` | selected rows, bulk bar, active filter chips |
| `chrome-sidebar` / `chrome-topbar` | `#2B2F36` / `#2B2F36` | `#000000` / `#272A2F` | chrome backgrounds (rule 5) |
| `emphasis` | `#16181B` | `#EDEDEE` | strong neutral emphasis |
| `bg` | `#ECECEA` concrete grey | `#1E2125` industrial grey | page background |
| `surface` / `surface-raised` | `#FFFFFF` / `#FFFFFF` | `#272A2F` / `#30343A` | cards, tables, forms / menus, dialogs |
| `surface-muted` / `surface-hover` | `#F2F2F0` / `#E6E6E3` | `#2E3136` / `#353940` | table header and stripes / row hover |
| `border` / `border-strong` | `#D3D3CF` / `#83878E` | `#3A3E45` / `#757A82` | dividers, card edges / inputs, checkboxes, secondary buttons (3.6 and 3.3:1) |
| `text` / `text-muted` / `text-subtle` | `#16181B` / `#53575E` / `#62666D` | `#EDEDEE` / `#B0B3B9` / `#9A9EA5` | body / secondary, labels / hints, placeholders, timestamps |
| `overlay` | ink at 45% | black at 65% | behind dialogs and drawers |
| `success` / `-subtle` | `#11764A` / `#E3F4EA` | `#4CC98C` / `#1D3328` | paid, active, done, signed |
| `warning` / `-subtle` | `#8F5500` / `#FDF1DC` | `#F0B45A` / `#3A2E1A` | due soon, needs attention, reported |
| `danger` / `-subtle` | `#B81F33` / `#FCE8EA` | `#FF7A86` / `#3D2024` | overdue, errors, rejected |
| `danger-solid` / `-hover` | `#B81F33` / `#971A2A` | `#C4283C` / `#A82133` | destructive buttons, white text |
| `info` / `-subtle` | `#0B6683` / `#E1F2F7` | `#5CC3DE` / `#1B333B` | draft, in progress, uploaded (teal) |
| `idle` / `-subtle` | `#53575E` / `#E6E6E3` | `#9AA3B5` / `#353940` | elevator idle or stopped; a confirmed idle period uses the same tone with a check icon |
| `stationary` / `-subtle` / `-solid`, `on-stationary-solid` | `#A34700` / `#FDEBD8` / `#E8740F`, ink | `#FFA257` / `#3D2A18` / `#FF9F45`, ink | orange: elevator Out of Service for no power or another problem, not broken ([ADR-077](DECISIONS.md#adr-077)); broken stays `danger`. Solid fills (board tiles) carry ink text |
| `stop-billed` | `#F5C518` | `#E9B949` | yellow: a month-strip day the elevator was stopped but that stays billed ([ADR-077](DECISIONS.md#adr-077), 2026-12-20); drawn with a `warning` inset ring so it shows 3:1 on light cards. An excluded day is `danger-solid` |
| `chart-1` to `chart-5` | `#1F4FB8`, `#0E8A8A`, `#5E86E3`, `#16181B`, `#83878E` | `#6E95F5`, `#2BB3A8`, `#A3BBF2`, `#EDEDEE`, `#9A9EA5` | series in this fixed order, never cycled, at most five |
| `chart-stroke` | `#FFFFFF` (= `surface`) | `#272A2F` (= `surface`) | 1 px separator on every fill and swatch, 4 px casing under every line |
| `chart-grid` | `#E6E6E3` | `#353940` | grid lines |

**Contrast** (WCAG 2.2, from the spec and re-checked by the token test): text / secondary / hint on white 17.8 / 7.3 / 5.8:1, on the light page 15.0 / 6.1 / 4.9:1; white on `#1F4FB8` 7.3:1, on `#3A68D8` 5.1:1; light link on white / page 7.3 / 6.2:1; dark link `#8EB0FF` on cards 6.7:1; nav text on steel / black 11.5 / 18.0:1; input outline 3.6 (light) / 3.3:1 (dark); white on the danger button 6.4 / 5.7:1. Every status text passes 4.5:1 on its badge background and on cards in both themes. Axe checks every preview screen in both themes in the e2e suite ([TESTING.md](TESTING.md)).

**Chart palette check** (dataviz validator, from the spec): this order passes the colour-blind check (worst neighbouring pair ΔE 13.2 light, 10.9 dark) and the normal-vision check (15.7 and 16.1). Ink, white and grey fail the lightness and chroma checks by design, as v2 did, so every multi-series chart keeps its legend with values and a table view. Don't make dark `chart-3` lighter: it must stay distinct from `chart-4`.

### 2.2 Typography

**Font: Inter Variable**, self-hosted from `@fontsource-variable/inter` (OFL 1.1) using its `opsz` + `wght` files for the `latin`, `latin-ext`, `cyrillic` and `cyrillic-ext` subsets, so Romanian (ă, â, î, ș, ț) and Russian render in one face. `font-optical-sizing: auto` is on; fonts load from our own origin only (no Google request at build or run time). TailAdmin's Outfit font has no Cyrillic and is removed. Statement PDFs keep Noto Sans ([ADR-013](DECISIONS.md#adr-013)).

**Display font: Space Grotesk 700** (v2, brand book headlines), self-hosted from `@fontsource/space-grotesk` (OFL 1.1), `latin` and `latin-ext` 700 files only. It is the `--font-display` token and applies to `text-page-title`, `text-section-title`, `text-card-title`, `text-kpi` and `text-logo-hero` only (one rule in `theme.css`, since Tailwind's `text-*` utilities cannot carry a font family); the wordmark uses it through `text-section-title` in the sidebar and `text-logo-hero` above the sign-in card. Space Grotesk has no Cyrillic, so under `lang="ru"` those sizes use Inter at the same weight and a Russian heading never mixes two faces.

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
| `text-logo-hero` | Word mark above the sign-in card (Max, 2026-12-13) | 48 / 56 | 700 (display) | -0.03em |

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
| `duration-slow` | 240 ms | dialogs, drawers and folding sidebar sections (`.fold-panel`: grid rows 0fr to 1fr with a fade, focus ring drawn inside) |
| `ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | all of the above |

Skeletons pulse gently. The AI assistant's button in the top bar has a `primary` halo that swells and fades once in 5 s (`.assistant-pulse`, asked by Max 2026-12-29). While a page loads, the elevator in the loading window goes between its floors (`.elevator-cab`, 6 s, [ADR-121](DECISIONS.md#adr-121)). No other looping animation. All durations become 0 under `prefers-reduced-motion`.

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
