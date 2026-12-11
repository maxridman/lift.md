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
7. **Office and field differ.** Desktop-first for office work; phone screens are designed separately for technicians (section 5), not shrunk.

## 2. Tokens

All tokens are CSS custom properties defined once in `src/ui/theme/tokens.css` (light values on `:root`, dark values on `.dark`) and exposed to Tailwind 4 through `@theme inline` in `src/ui/theme/theme.css`. Components use the semantic names below, never palette values, hex codes or pixel values. Raw values appear only in `tokens.css`, `theme.css` and `fonts.css` (the `@font-face` rules for Inter); the token lint enforces this. Palette names in the tables (`gray-900`, `green-600`) are a reference for the literal values written in `tokens.css`, since Tailwind's default palette is reset. Changing a token changes every page; no page needs editing.

### 2.1 Colour

A premium neutral palette (Tailwind's `gray` as reference) with one brand accent, **`#0466C8`** ([ADR-031](DECISIONS.md#adr-031)). Brand values live only in `src/ui/theme/brand.css` (`--brand-*`); `primary` tokens point at them, so the final branding replaces one file. Contrast (checked 2026-12-11): `#0466C8` on white 5.6:1, white on `#0466C8` 5.6:1; on dark backgrounds the lighter `#4D9BE6` is used for text and focus (6.9:1 on gray-950).

| Token | Light | Dark | Use |
|---|---|---|---|
| `primary` (text, links, focus ring, selected nav item) | `#0466C8` | `#4D9BE6` | accent on neutral surfaces |
| `primary-solid` / `primary-solid-hover` / `on-primary` | `#0466C8` / `#0353A4` / white | `#0466C8` / `#3B8FE0` / white | primary button fill and its text |
| `primary-subtle` | `#0466C8` at 8% | `#4D9BE6` at 15% | selected rows, active filter chips |
| `emphasis` | gray-900 | gray-100 | strong neutral emphasis (renamed from `secondary` in M0 to avoid clashing with the secondary button and `text-secondary`; secondary buttons use `surface` + `border`) |
| `bg` | gray-50 | gray-950 | app background behind content |
| `surface` / `surface-raised` / `surface-muted` | white / white / gray-50 | gray-900 / gray-800 / gray-800 at 50% | cards, tables / menus, dialogs / table stripes, hover |
| `border` / `border-strong` | gray-200 / gray-300 | gray-800 / gray-700 | dividers, inputs / input hover |
| `text` / `text-muted` / `text-subtle` | gray-900 / gray-600 / gray-500 | gray-50 / gray-400 / gray-500 | body / secondary / placeholders |
| `success` | green-700 | green-500 | paid, confirmed, signed |
| `warning` | amber-700 | amber-400 | due soon, reported (unconfirmed), stale inputs |
| `danger` | red-700 | red-400 | overdue, rejected, negative amounts (text and icons) |
| `danger-solid` / `danger-solid-hover` | red-600 / red-700 | red-600 / red-700 | fill of destructive buttons behind white text (4.8:1) |
| `info` | sky-700 | sky-400 | draft, in progress, uploaded |
| `idle` | orange-700 | orange-400 | elevator idle or stopped; a confirmed idle period uses the same tone with a check icon |
| `chart-1` to `chart-5` | `#0466C8`, `#0D9488`, `#D97706`, `#7C3AED`, `#DB2777` | `#4D9BE6`, `#0D9488`, `#D97706`, `#8B5CF6`, `#DB2777` | chart series in this fixed order, never cycled (at most 5 series); both sets pass the dataviz palette validator (lightness band, chroma, colour-blind separation) against their surface |

Each semantic colour also has a `-subtle` background (50 in light, 15% alpha in dark) for badges and alerts. Every text and background pair meets 4.5:1 (3:1 for large text, icons and borders of controls). The light semantic colours use the 700 shades because the 600 shades miss 4.5:1 on their `-subtle` badge backgrounds. Axe checks every preview screen in both themes in the e2e suite ([TESTING.md](TESTING.md)).

### 2.2 Typography

**Font: Inter Variable**, self-hosted from `@fontsource-variable/inter` (OFL 1.1) using its `opsz` + `wght` files for the `latin`, `latin-ext`, `cyrillic` and `cyrillic-ext` subsets, so Romanian (ă, â, î, ș, ț) and Russian render in one face. `font-optical-sizing: auto` is on; fonts load from our own origin only (no Google request at build or run time). TailAdmin's Outfit font has no Cyrillic and is removed. Statement PDFs keep Noto Sans ([ADR-013](DECISIONS.md#adr-013)).

Defined once as `--text-*` tokens with their line height, weight and tracking (Max, 2026-12-11):

| Token | Element | Size / line height (px) | Weight | Tracking |
|---|---|---|---|---|
| `text-page-title` | Page heading | 26 / 32 | 600 | -0.02em |
| `text-section-title` | Section heading | 18 / 26 | 600 | -0.01em |
| `text-card-title` | Card heading | 15 / 22 | 600 | -0.01em |
| `text-body` | Body text | 14 / 20 | 400 | 0 |
| `text-nav` | Navigation | 13 / 20 | 500 | 0 |
| `text-table` | Table content | 13 / 18 | 400 | 0 |
| `text-table-head` | Table headers | 12 / 16 | 500 | 0 |
| `text-label` | Form labels | 13 / 18 | 500 | 0 |
| `text-secondary` | Secondary text | 12 / 16 | 400 | 0 |
| `text-kpi` | KPI values | 32 / 38 | 600 | -0.02em |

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
