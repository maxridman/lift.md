# Design System

*Owner of: UI components, tokens (colour, type, spacing), layouts, responsive behaviour, i18n in the UI, accessibility and frontend coding standards. Status: **component base not chosen yet** (OQ-19, [ADR-019](DECISIONS.md#adr-019)). Recommended: TailAdmin free for Next.js. This document holds whichever base is chosen: feature code only ever imports from `src/ui/`, and the tokens below are lift.md's own names. Section 10 applies only if TailAdmin is selected.*

## 1. Principles

1. **Dense and calm in the office, big and simple in the field.** Accounting works in large tables on desktop; servicing and technicians act on a phone in a machine room with gloves and bad signal.
2. **One component per job.** Before writing UI, look in section 5. If something is missing, add it to `src/ui/` (not to a module) and to this document in the same change.
3. **Money and status are never ambiguous.** Amounts are right-aligned, tabular figures, with currency; statuses always use `StatusBadge` with text, never colour alone.
4. **Server first.** Pages are React Server Components; `'use client'` only on the leaf that needs state, events or browser APIs.
5. **Accessible by default.** WCAG 2.2 AA (section 8).

## 2. Tokens

Defined once as Tailwind 4 `@theme` variables in `src/ui/theme.css`. Components use the semantic names, never raw palette values.

### 2.1 Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `primary` | brand-500 (`#465FFF` in TailAdmin) | brand-400 | primary buttons, links, focus ring |
| `surface` / `surface-muted` | white / gray-50 | gray-900 / gray-800 | page, cards, table stripes |
| `border` | gray-200 | gray-800 | dividers, inputs |
| `text` / `text-muted` | gray-900 / gray-500 | white / gray-400 | body / secondary text |
| `success` | green-600 | green-500 | paid, confirmed, signed |
| `warning` | amber-500 | amber-400 | due soon, reported (unconfirmed), stale inputs |
| `danger` | red-600 | red-500 | overdue, rejected, destructive actions |
| `info` | sky-600 | sky-500 | draft, in progress, uploaded |
| `idle` | orange-500 | orange-400 | elevator idle or stopped |

Every text/background pair meets 4.5:1 (3:1 for large text and icons). Dark mode is supported but not an MVP priority; light is the default.

### 2.2 Typography

- **Font: Inter** (variable, self-hosted via `next/font`), subsets `latin`, `latin-ext` and `cyrillic`, so Romanian (ă, â, î, ș, ț) and Russian render in one face. TailAdmin's default font, Outfit, has no Cyrillic, so it is replaced. PDFs use Noto Sans ([ADR-013](DECISIONS.md#adr-013)).
- Numbers in tables and money: `font-variant-numeric: tabular-nums`.

| Token | Size / line height (px) | Use |
|---|---|---|
| `text-xs` | 12 / 18 | table meta, badges |
| `text-sm` | 14 / 20 | **default** for tables, forms, body on desktop |
| `text-base` | 16 / 24 | mobile body and inputs (prevents iOS zoom) |
| `title-sm` | 18 / 28 | card titles |
| `title-lg` | 20 / 30 | page titles |
| `heading-6` | 24 / 32 | dashboard figures (M7) |

### 2.3 Spacing, radius, elevation

- 4 px base scale (Tailwind default). Page padding 16 px mobile, 24 px desktop; card padding 16 / 24; form field gap 16; table cell padding 8 × 12 (compact) or 12 × 16 (default).
- Radius: inputs and buttons 8 px (`rounded-lg`); cards 16 px (`rounded-2xl`); badges `rounded-full`.
- Elevation: borders over shadows; one shadow level for menus, dialogs and sticky headers.
- Touch targets at least 44 × 44 px on mobile screens.

### 2.4 Breakpoints

`sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536 (Tailwind defaults; TailAdmin also defines `2xsm` 375 and `xsm` 425). The sidebar collapses to a drawer below `xl`.

## 3. Layouts

| Layout | Route group | Description |
|---|---|---|
| **App shell** | `[locale]/(app)` | Sidebar (navigation filtered by permissions), header (search, notifications, locale switch, user menu), content area with `PageHeader` and breadcrumbs. |
| **Auth** | `[locale]/(auth)` | Centred card: login, 2FA, password set and reset. Shows lift.md's phone number (logged-out QR scans land here). No elevator data. |
| **Mobile field** | `[locale]/(app)/m/*` | No sidebar; top bar with back and elevator code; single column; primary actions as full-width buttons in a sticky bottom bar. Used by the QR elevator page. |
| **List page** | any | `PageHeader` (title, primary action), then `FilterBar`, then `DataTable` with keyset paging; a bulk-action bar appears when rows are selected. |
| **Detail page** | any | `PageHeader` with `StatusBadge` and actions, a summary `Card` grid, then `Tabs` (details, history, files, audit). |
| **Print** | Gotenberg templates | Statements and QR label sheets; A4; outside the app shell. |

Navigation entries are declared per module (`modules/<m>/ui/nav.ts`) with the permission that shows them; the shell merges them. Hiding an entry is convenience only: the server still checks permissions.

## 4. Responsive behaviour

| Screen | Desktop (`xl`+) | Tablet (`md`–`lg`) | Phone (< `md`) |
|---|---|---|---|
| Statements, receivables, register lists | full `DataTable`, sticky header, column picker | fewer default columns | card list (`DataTable` mobile mode), filters in a sheet |
| Billing review and approval | table with a side-panel diff | table, diff in a sheet | read-only summary; approval not offered on phones |
| Idle periods, spare parts | table | table | card list and full-screen form |
| QR elevator page | works, but designed for phones | same | primary target: status, open idle period, history, sticky actions |
| Admin (users, permissions) | matrix table | horizontal scroll | read-only |

Webview rules: no hover-only interactions, no `window.open` popups, file inputs use `accept` and `capture` for the camera.

## 5. Component catalogue (`src/ui/`)

**Primitives** (from the chosen base, restyled with tokens): `Button` (variants `primary`, `secondary`, `ghost`, `danger`; sizes `sm`, `md`, `lg`), `Input`, `Textarea`, `Select`, `Combobox`, `Checkbox`, `Switch`, `RadioGroup`, `Field` (label, hint, error), `Dialog`, `Sheet`, `DropdownMenu`, `Tooltip`, `Tabs`, `Card`, `Badge`, `Alert`, `Toast`, `Skeleton`, `Avatar`, `Breadcrumbs`, `CursorPagination`.

**lift.md components** (built once, used by every module):

| Component | Purpose | Key rules |
|---|---|---|
| `AppShell`, `SidebarNav`, `PageHeader` | layout | nav filtered by the permission set passed from the server |
| `DataTable` | TanStack Table v9 wrapper: server-driven keyset paging, sorting, column visibility, row selection, sticky header, mobile card mode, empty and loading states | filter and sort state live in the URL; never loads all rows |
| `FilterBar` | search and filter chips bound to URL params | search debounced 300 ms |
| `MoneyText` | formats bani as `1 234,56 lei` per locale | right-aligned, tabular, negatives in `danger` |
| `MoneyInput` | edits MDL, emits integer bani | parses the string to bani; never uses floats |
| `DateInput`, `DateRangePicker` | `dd.MM.yyyy`, `Europe/Chisinau`; ranges are `[from, to)` with a "still ongoing" option | labels the exclusive end as "back in service on" |
| `StatusBadge` | one map from domain status to colour, label and icon | covers statement version, payment, idle period, spare part, e-Factura submission |
| `PermissionGate` | renders children only if the server-provided permission set has the code | cosmetic only |
| `ConfirmDialog` | destructive or money-changing actions | sensitive actions require a `ReasonField` |
| `ReasonField` | required reason for sensitive actions and corrections | at least 5 characters |
| `FileUploader` | presigned direct upload with progress, retry, an IndexedDB queue for weak signal, and camera capture | type and size limits from [SECURITY.md](SECURITY.md) |
| `FileList`, `MediaGallery` | attachments and photos with thumbnails | downloads via `/api/v1/files/{id}` |
| `Timeline` | elevator history and audit history | keyset paging |
| `EmptyState`, `ErrorState` | standard empty and error views | error shows the translated problem `code` and the request id |
| `ChecklistPanel` | blocking checklists (billing period: unconfirmed idle, units without fee, missing VAT rule) | each item links to its fix |
| `KanbanBoard` (M4) | `@dnd-kit` board for projects and sales | keyboard-accessible moves |

Each component has a typed props interface and a component test, and does no data fetching and no module imports.

## 6. Forms

- `react-hook-form` + `zodResolver` with the **same Zod schema** the server action uses (exported from the module's `schemas.ts`).
- Server errors map back to fields: `ActionResult.problem.errors[]` gives `path` and `code`; messages are translated from `code`.
- Submit buttons disable while pending; every mutating form sends an idempotency key generated on mount.
- Labels above inputs; required fields marked; hints under the field.

## 7. Internationalization

- next-intl with locale-prefixed routes (`/ro/...`, `/ru/...`), default `ro`, user preference stored on `user.locale`.
- Messages in `messages/ro.json` and `messages/ru.json`, namespaced per module; CI fails on missing keys. No hard-coded user-facing strings.
- Formatting via `Intl` with `ro-MD` and `ru-MD`: dates `dd.MM.yyyy`, amounts `1 234,56 lei`. Timezone fixed to `Europe/Chisinau`.
- Domain data (client names, addresses) is shown as entered, not translated. Enumerations (reasons, statuses) are translated by key.
- Generated documents use `client.document_locale` (default `ro`); statement templates exist in ro and ru; e-Factura XML content is Romanian.
- English UI is not planned (OQ-09).

## 8. Accessibility

WCAG 2.2 AA: semantic HTML first; every input has a visible label; visible focus on every interactive element; full keyboard use including tables, dialogs and the kanban board; colour is never the only signal; `aria-live` for toasts and async results; errors linked with `aria-describedby`; `prefers-reduced-motion` respected. Playwright runs axe checks on the critical journeys ([TESTING.md](TESTING.md) section 5).

## 9. Frontend coding standards

- Server Components by default; `'use client'` only on leaves. Server Components never `fetch` our own API; they call module query functions.
- Feature code imports UI only from `@/ui`, never from the base library or the template directly.
- Files and folders in kebab-case; a component with parts gets a folder (`index.tsx` composes, siblings hold parts, `types.ts` holds props).
- Variants with `cva`, class merging with `cn`; add a variant instead of overriding classes at call sites.
- No `dangerouslySetInnerHTML` (lint rule). No inline colours or pixel values outside tokens.
- No new UI dependency without updating this document.
- Component tests with Testing Library cover render, interaction, accessible name and keyboard path.

## 10. TailAdmin adoption plan (only if OQ-19 = TailAdmin)

TailAdmin free for Next.js (v2.5.2, MIT) already uses the same base as lift.md: Next.js 16, React 19, Tailwind 4, `@base-ui/react` primitives with `cva`, TanStack Table v9, react-hook-form + Zod, next-intl. Adoption:

1. Copy its `components/ui/*` primitives, the `layout/app-layout` header and sidebar, the theme context, `hooks/use-mobile.ts`, the icons and `utils/cn` into `src/ui/`, keeping the MIT notice in `src/ui/LICENSE-tailadmin`.
2. Map its colours to the semantic tokens (section 2.1); replace Outfit with Inter; drop its sample locales (en, ar, es, de) and RTL support.
3. Do not copy demo dashboards, charts, maps, calendar, carousels, chat/email/support pages or the alternative layouts. Do not add ApexCharts, FullCalendar, Swiper, flatpickr or jsvectormap; M7 picks its chart library then.
4. Build the lift.md components (section 5) on top of the copied primitives.
5. Record the copied template version in [PROGRESS.md](PROGRESS.md). Later template releases are reviewed by hand; there is no automatic upgrade path.
