# Frontend Architecture

*Owner of: frontend layers and import rules, route structure, rendering and data flow, forms and UX rules, internationalization mechanics, user preferences, dev-only surfaces (`/ui-preview`, preview screens with mock data) and frontend coding standards. Visual rules and tokens: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md). Component registry: [UI-COMPONENTS.md](UI-COMPONENTS.md). Server modules and boundaries: [ARCHITECTURE.md](ARCHITECTURE.md#4-module-boundaries).*

## 1. Layers

Each layer may import only from the layers listed for it; `eslint-plugin-boundaries` enforces this in CI.

| Layer | Path | Contains | May import |
|---|---|---|---|
| UI primitives | `src/ui/primitives/` | restyled TailAdmin primitives, `Icon` | `src/ui/theme` |
| Brand | `src/ui/brand/`, `src/ui/theme/brand.css` | `BrandLogo`, favicon, app name, accent scale; the only place identity is defined ([ADR-031](DECISIONS.md#adr-031)) | `src/ui/theme` |
| Charts | `src/ui/charts/` | `Chart` wrapper; only `adapter.tsx` imports the chart library | primitives, `src/ui/theme` |
| Layouts | `src/ui/layout/` | `AppShell`, `SidebarNav`, `TopBar`, `PageHeader`, `MobileNav`, `FieldLayout` | primitives |
| Shared business components | `src/ui/data/`, `src/ui/forms/`, `src/ui/patterns/` | `DataTable`, `FilterBar`, `MoneyText`, `MoneyInput`, `StatusBadge`, `ListPage`, `EditDrawer`, ... | primitives, charts, layouts, `platform/money` and `platform/dates` (pure helpers only) |
| Feature components | `src/modules/<m>/ui/` | module pages' parts, forms, column definitions, `nav.ts` | `@/ui`, the module's own `schemas.ts` and types, other modules' public types via `@/modules/<m>` |
| Routes (pages and handlers) | `src/app/` | thin pages, layouts, route handlers, server action wiring | `@/ui`, `@/modules/<m>` (index only), `platform/` |
| Business logic | `src/modules/<m>/service/`, `engine/` | domain rules; no React, no Next.js | `platform/`, other modules via `@/modules/<m>` |
| Data access | `src/modules/<m>/db/`, `queries/` | Drizzle schema and queries of that module only | `platform/db` |
| API integrations | `src/integrations/` | adapters for module ports | `platform/`, port types |
| Background processing | `src/worker/` | pg-boss handlers calling module services | `@/modules/<m>`, `platform/`, `composition/` |
| Dev-only | `src/dev/preview/` | `/ui-preview` sections, preview screens, mock fixtures and the in-memory data source | `@/ui`, module types; imported only by `page.preview.tsx` routes (lint rule) |

Business logic never imports React, Next.js or `src/ui/`; UI never imports `db/`, `service/` internals or integrations.

## 2. Routes

```
src/app/
  [locale]/                       # ro (default), ru, en
    (auth)/login, forgot-password, reset-password   # public; reset-password also sets a new user's first password (2fa later, ADR-036)
    (app)/                        # requires a session (server layout calls currentActor, else redirects to login)
      page.tsx                    # operations dashboard
      register/clients, buildings, elevators, contracts, import, qr-labels
      m/elevators/[id]            # field layout, opened from a QR scan
      servicing/ ... billing/ ... admin/ ... settings/profile, settings/preferences
    ui-preview/                   # dev-only, see section 8 (page.preview.tsx files)
      layout.preview.tsx          # flag guard + preview-only messages
      (shell)/                    # AppShell with the preview role switcher
        page.preview.tsx          # component showcase
        screens/dashboard, elevators, elevators/[id], clients, clients/[id], servicing, finance, forms
      (field)/screens/field-elevator   # FieldLayout (phone)
  e/[token]                       # QR scan entry, outside [locale]
  api/...                         # route handlers (docs/API.md)
src/proxy.ts                      # locale, nonce CSP, auth redirect, request id, rate limit, dev-route guard
```

Since M1 phase 6 the `(app)` layout renders `AppShell` with the real navigation (`(app)/_components/app-frame.tsx`; sign-out from the user menu) and `/admin/users`, `/admin/users/[id]` exist. Module screens live in the module (`modules/identity/ui/`), pages stay thin; server actions return `ActionResult`, and `useProblem` puts field errors on the form or shows a toast with `problems.<code>`. Permission names come from next-intl (`permissions.<code with _ for .>`, `permissionGroups.<module>`). Role names are resolved on the server by `(app)/_lib/role-labels.ts`: a custom role's own name in the page language, else `roles.<code>`; pages hand screens `RoleOption[]` (alphabetical). `/admin/roles`, `/admin/roles/new` and `/admin/roles/[code]` (role editor) need `identity.role.manage` (ADR-045).

Since M1 phase 9 the register pages exist: `/register/clients`, `/register/clients/[id]`, `/register/elevators`, `/register/elevators/[id]` and `/register/contracts/[id]` (buildings are managed inside the client page; the import pages came in phase 10). Phase 11 added the sticker card on `/register/elevators/[id]` (`ElevatorQrCard`), the issue and print buttons on the elevators list (`QrSheetActions`), the phone page `/{locale}/m/elevators/[id]` (`FieldElevatorScreen` in `FieldLayout`, outside the desktop shell) and `/{locale}/m/scan/[state]` (replaced, unknown, forbidden). Each page checks `register.read` and answers 404 without it (`(app)/register/_lib.ts`), reads the list state from the URL with `parseTableState` and the shared definitions in `modules/register/ui/table-defs.ts`, and fetches one keyset page on the server; a stale cursor falls back to the first page. `useTableUrlState` returns a third value, `pending`, true while the server renders the new URL, which the screens pass to `DataTable` as `loading`. Fees are rendered only when `canSeeFees` (billing.read or register.fee.write) says so; the services null them anyway. Every register mutation uses `SchemaFormDrawer` (`@/ui`, `src/ui/forms/schema-form-drawer.tsx`; it was `RegisterForm` in the register module until M2 phase 4, when servicing needed it too): a `FormDrawer` whose fields are described as data and validated with the action's own Zod schema; archive, remove and cancel go through `ConfirmDialog` (with a reason where the service needs one). The shell's search box calls `searchRegisterAction` for users with `register.read`.

Since M2 phase 4 the phone page `/{locale}/m/elevators/[id]` composes servicing into the register's `FieldElevatorScreen` through its slots (`notice`, `actions`, `children`; the register may not import servicing): with `servicing.read` it shows the open stop (`OpenIdleNotice`), the servicing history (`ServicingHistory`) and the work buttons (`FieldServicingButtons`: log a visit with photos, report stopped or back in service, request a part; each with its write permission). The desktop elevator page shows the same history. `/servicing/idle-periods` and `/servicing/parts` are the Head of Servicing's queues (`servicing.read` to see, `servicing.idle.confirm` and `servicing.parts.approve` for the buttons; oldest first, at most 200 with a notice when full). Their server actions are in `(app)/servicing/actions.ts`: phone records (visit, stop, back in service, part) and part approval are idempotent; confirm and reject rely on the services' row lock and state check. `FieldLayout` brings its own toast and tooltip providers because it stands outside `AppShell`. A `files` field in `SchemaFormDrawer` holds the submit while uploads run.

Since M2 phase 7 the nav group "Billing" (`billing.read`) holds `/billing/periods` (months, newest first, with a link to open the month that just ended), `/billing/periods/[month]` (the checklist of what blocks or deserves a look before approval, the generate button with `billing.statement.generate`, and the review table: client, contract, status and flags, elevators, idle days, parts, total, change against last month, warnings; the `show` filter and the search run on the loaded month, at most a few hundred rows), `/billing/statements/[id]` (summary, lines with billable days, versions) and `/billing/settings/vat` (rules list; "New VAT rule" drawer with `billing.vat_rule.write`). `/billing` redirects to the months. Pages use `billingReader` (404 without `billing.read`); contract numbers and client names come from `register.describeContracts` only with `register.read`, and links to register or servicing pages show only with their read permission. Server actions are in `(app)/billing/actions.ts`; generation runs in the request (one transaction, about 0.2 s for 214 contracts) and is harmless to repeat. Month names come from `formatMonth` in `platform/dates`. Since M2 phase 8 the month page has "Approve N drafts" and the statement page "Approve" (`ApproveButton` in `modules/billing/ui`, with `billing.statement.approve` and `billing.statement.generate`; a confirm dialog with the issue date, an idempotency key per attempt, a warning toast listing refused statements); without company details the month page shows an alert linking to `/billing/settings/company` (company details drawer, `billing.vat_rule.write` to edit). An approved statement shows "Download PDF" (`/api/v1/files/{id}`) or "PDF is being prepared" until the worker has rendered it. Since M2 phase 9 the month page has "Close month" (`billing.period.close`, disabled with an info alert while something blocks it) and, on a closed month, "Reopen month" with a required reason (`billing.period.reopen`); an approved statement has "Correct" with a required reason (`billing.statement.correct` and generate). The buttons are in `modules/billing/ui/period-actions.tsx`. With `billing.statement.manual_line` the statement page also has "Add line" (a `SchemaFormDrawer` with elevator, description, quantity, unit, price and reason) and a remove button on each manual line (`modules/billing/ui/manual-line.tsx`). The bell in the shell shows the last 20 notifications, loaded in the `(app)` layout with `listMyNotifications` and translated by `useBellItems` (`modules/notifications/ui/bell.tsx`, messages `notifications.templates.*`); "Mark all as read" calls `markNotificationsReadAction`. Since M2 phase 10 the month page has an Invoices card under the statements (`modules/billing/ui/invoices-card.tsx`): "Issue N invoices" (`billing.statement.approve`), "Send to e-Factura" (`billing.efactura.upload`), "Download XML" and "Mark exported" (`billing.export`), each through a `ConfirmDialog` over a snapshot of the selected ids; the table shows invoice status, the upload state with series and number, and "Check e-Factura first" for an upload that may exist there. An alert says when the demo (fake) e-Factura is in use or no API user is saved. `/billing/settings/efactura` (nav "e-Factura", `admin.integrations.manage`, else 404) edits the API user in a `SchemaFormDrawer` with a `password` field. The bell renders `billing.efactura.problem` with a link to the month. Since M2 phase 11 ([ADR-055](DECISIONS.md#adr-055)) the Billing nav also has "Payments" (`/billing/payments`, `billing.read`; "Record payment" drawer with `billing.payment.write`, clients limited to those with statements) with `/billing/payments/[id]` (allocations with reverse, "Allocate" oldest first, void with a reason), and "Receivables" (`/billing/receivables`, `billing.read` or `billing.receivables.read`; status filter overdue, open, credit; search; "Download XLSX" with `billing.export`) with `/billing/clients/[id]` (the client's statements with payment status, and payments; `billing.read`). A nav item's `permission` can be a list, shown when the user holds any of them. The bell renders `billing.payments.mismatch`. Since M2 phase 12 the month page header has "Download lines (XLSX)" with `billing.export` (`statements.xlsx` in the UI language), open or closed, and "Mark exported" on the Invoices card needs `billing.efactura.upload`. Since M3 phase 1 the nav group "Bank" (`bank.read`) holds `/bank/settings/accounts` (own accounts; "Add Account" drawer and "Archive" with `bank.settings.write`); bank pages use `bankReader` (404 without `bank.read`) and actions in `(app)/bank/actions.ts`. Since M3 phase 4 the group also holds "Statements": `/bank/imports` (upload card with `bank.import`, recent imports) and `/bank/imports/[id]` (check result or failure with line and field, totals per day to compare with the bank, the lines with "New Only" / "All Lines", "Import New Lines" with a confirm dialog); both refresh themselves while the worker works (`useRefreshWhile`). Since M3 phase 7 it also holds "Review Queue": `/bank/transactions?tab=review|unmatched|matched|debits` (tab in the URL, counts on the tabs, newest 200 lines a tab) and `/bank/transactions/[id]` (the line, its suggestions with Confirm and Reject, "Match to a Client" (`billing.payment.write` too; clients with an approved statement), "Give a Category" with "remember" (`bank.settings.write`), the decisions with Reverse and a required reason, the history card). Status domain `bankLine` in `StatusBadge`. Since M3 phase 8 it also holds "Categories and Rules": `/bank/settings/categories` (remembered counterparty rules with Archive behind `bank.settings.write`, and the seeded categories with what they apply to). The file input is `FilePicker` from `@/ui`, shared with the register import. Since M4 phase 4 the nav group "Projects" holds "Projects" (`/projects`, `projects.read`, else 404; `?view=board` shows open projects on a read-only `KanbanBoard` by stage; "New Project" drawer with `projects.manage`, site picked from `register.describeBuildings` as `clientId:buildingId`, idempotency key) and "My Tasks" (`/projects/tasks`, `projects.task.work`; open tasks of the person or their department, newest 200, linking to `/projects/{id}?task=`). `/projects/[id]` has the stage stepper, "Complete {stage}" and a "More" menu (edit, step back with a reason, hold, resume, cancel with a reason; `projects.manage`), and tabs in the URL (`?tab=board|history|details`; history and files load only for their tab). The task board moves cards by drag or the "Move" menu where `canWorkOn` allows; `?task=` opens `TaskDrawer` (status buttons, edit and assign with `projects.task.write`, comments, files with purpose `projects.files`); a task id from another project opens nothing. Screens are in `modules/projects/ui`, actions in `(app)/projects/actions.ts`, shared page helpers in `(app)/projects/_lib.ts`. Status domains `project` and `task` in `StatusBadge`.

Since M1 phase 5 `proxy.ts` sends a page without a session cookie to `/{locale}/login?next=<path>` (public pages: login, forgot-password, reset-password and the dev-only `ui-preview`). After login the form goes to `next` only if `safeNextPath` accepts it. Auth forms post JSON to `/api/auth/*` from client components and map the answer to ok, invalid, rate-limited or failed.

Locale is the first path segment; the proxy redirects `/` to the user's saved locale, else `ro`. Pages are thin: they read params, call a module query with the actor, and render components.

## 3. Rendering and data flow

- **Server Components by default.** `'use client'` only on leaves that need state, events or browser APIs (tables' interactive parts, forms, menus, charts).
- **Reads:** Server Components call module query functions directly (`await listElevators(actor, params)`); they never `fetch` our own API. List queries return keyset `Page<T>`.
- **Writes:** forms call server actions wrapped in `runAction` (Zod parse, `authorize`, problem mapping, `revalidatePath`). Every mutating form sends an idempotency key created on mount ([API.md](API.md)).
- **URL is state** for filters, sort, page cursor, selected tab and open drawer (`?edit=<id>`), so back, refresh and shared links work.
- **No client data store.** No Redux or global query cache; client state is local to the leaf component. Optimistic UI only where a workflow needs it.
- **Charts** are client components loaded with `next/dynamic` and `ssr: false`, so the chart library never lands in the server bundle or on pages without charts.

## 4. Forms and UX

- react-hook-form with `zodResolver` and the **same Zod schema** the server action uses (exported from `modules/<m>/schemas.ts`).
- Server errors map back to fields: `ActionResult.problem.errors[]` gives `path` and `code`; messages are translated from the `code`, so validation messages read the same everywhere.
- Labels above inputs, required fields marked, hints under the field; submit buttons disable while pending and show progress.
- **Quick edits** in an `EditDrawer`; **complex workflows** (billing period, import, onboarding) on dedicated pages.
- **Unsaved changes:** `UnsavedChangesGuard` warns on navigation and tab close for dirty forms. Long forms (import mapping, field reports on a phone) keep a draft in `sessionStorage` keyed by form and entity, cleared on submit.
- **Destructive or money-changing actions** require `ConfirmDialog`; sensitive ones require a reason.
- **Idempotent submits (M2 phase 1):** forms whose action changes money or documents send an `idempotencyKey` from `useIdempotencyKey` (`@/ui`): made on the first submit, kept after a refusal (a retry is the same request), renewed after a success. `SchemaFormDrawer` sends it with `idempotent`; the action passes `idempotency: { scope }` to `runAction`, which strips the key, runs the service in the key's transaction (third argument `tx`) and replays the first result (docs/API.md section 2). First user: setting a monthly fee.
- **Feedback for every action:** success toast or inline result; errors show the translated message, the problem `code` and the request id.
- **Keyboard:** full keyboard use is required; shortcuts are few and documented in the shell's help menu: `/` or `Ctrl/⌘ K` search, `g` then a letter for navigation, `n` new item on list pages, `Esc` closes drawers and dialogs. Shortcuts never fire inside inputs.

## 5. Internationalization

- next-intl with locale-prefixed routes: **`ro` (default), `ru`, `en`** ([ADR-026](DECISIONS.md#adr-026)).
- Messages in `messages/{ro,ru,en}.json`, namespaced per module (`register.elevators.title`); no hard-coded user-facing strings in components, services return codes, not sentences. CI fails on a key missing in any locale and on unused keys.
- Formatting through `Intl` with `ro-MD`, `ru-MD` and `en` (Moldova conventions in all three): dates `dd.MM.yyyy`, times 24 h, amounts `1 234,56 lei` (MDL), timezone fixed to `Europe/Chisinau`. Helpers live in `platform/dates` and `platform/money`; components never call `toLocaleString` themselves.
- Layouts allow about 40% longer labels than Romanian (Russian is usually longest): no fixed-width buttons or truncated nav labels; tooltips on truncation.
- Domain data (client names, addresses) is shown as entered. Enumerations (reasons, statuses) are translated by key.
- Generated documents use `client.document_locale` (`ro` default, `ru`); statements and e-Factura content are not produced in English.
- The user's language is stored on `user.locale` and switches from the user menu.

## 6. Permissions in the UI

The server passes the actor's permission set to `AppShell` once per request; `SidebarNav`, `PageHeader` actions, bulk actions and `PermissionGate` filter on it. This is cosmetic: every server action and query calls `authorize` first ([SECURITY.md](SECURITY.md)). Before M1 adds authentication, a `can(actor, code)` stub with the real signature and typed permission codes is used: outside the preview there is no user, so nothing is shown; in the preview a role switcher over the role codes in [SECURITY.md](SECURITY.md#2-authorization-model) (`admin`, `accounting`, `servicing`, `technician`, `management`, ...) shows what each role sees.

## 7. User preferences

| Preference | M0 (no users yet) | From M1 | Read by |
|---|---|---|---|
| Theme (light, dark, system) | `localStorage` key `ui-theme`, applied by `next-themes` before paint (no flash) | `identity.user_preference` | root layout |
| Language | the URL prefix, remembered in the next-intl cookie `ui-locale`; switching keeps the path and query (table state, tab) | `user.locale` | proxy, root layout |
| Sidebar collapsed, default table density | cookie `ui-prefs` (read by the server so the first render has no layout jump; under 4 KB) | `identity.user_preference`, mirrored in the cookie | `AppShell`, `DataTable` |
| Table preferences per `DataTable` id (visible columns, order, widths, density) | `localStorage` | `identity.user_preference` (`scope = 'table'`) | `DataTable` |
| Saved views per `DataTable` id | n/a | `identity.user_preference` (`scope = 'view'`) | `DataTable` |

M0 keeps preferences in the browser behind one `PrefsStore` interface; corrupt or outdated values fall back to defaults. M1 adds the database adapter once users exist, with no component changes ([DATABASE.md](DATABASE.md#2-identity)). Preferences never hold business data or secrets.

**Built in M1 phase 7.**
- The `(app)` layout reads the user's stored preferences (`getPreferences`) on every request and passes them to `AppShell` as `preferences` (built by `usePreferencesSync` in `modules/identity/ui`). Stored shell prefs win over the cookie; the cookie is still written on every change and used for a user who has never changed the shell.
- `PreferencesProvider` (`src/ui/layout/preferences-context.tsx`) holds table prefs and saved views in state, updates the screen at once and saves in the background (a failed save never blocks the page). `ShellProvider`, the user menu (theme, language) and `useTablePrefs` save through it when present; without it (the `/ui-preview`) table prefs stay in `localStorage` and there is no "Views" menu.
- Theme: `next-themes` still applies the browser's copy before paint. On a browser with nothing stored, the stored theme replaces it once after mount (one repaint on the first visit only).
- Language: choosing a language in the user menu saves `user.locale`. After sign-in the login form goes to `/{locale}/start?next=…`, which checks `next` again (`safeNextPath`) and opens it in the user's saved language (`withLocalePrefix`, only for localized paths). The auth pages (login, forgot, set password) show a language switch under the form; it keeps the query, so a set-password token survives, and that language is only a first guess.

## 8. Dev-only surfaces

- **Where it runs:** local development; Max's own PC through the `ui-preview` Compose profile (`docker/preview.Dockerfile`, built locally, bound to `127.0.0.1`, never pushed; guide in [LOCAL-DEMO.md](LOCAL-DEMO.md)); and, from Phase 5, a separate preview image on staging built with the flag. The production image never contains it.
- **`/ui-preview`** is the internal visual reference: typography, colour palette, buttons and icons, form elements, tables, filters, cards, status indicators, dialogs and drawers, navigation, charts, loading, empty and error states, both themes and responsive frames. Each section renders the real `@/ui` components; adding a component adds its section ([UI-COMPONENTS.md](UI-COMPONENTS.md)).
- **Preview screens** (`/ui-preview/screens/*`) are the Phase 3 representative screens, built only from `@/ui` components with hand-written, deterministic mock data in `src/dev/preview/` (Moldovan names in Romanian and Russian, Chișinău and Bălți addresses, 13-digit IDNOs, MDL IBANs and amounts, long names to test overflow; no real client data). An in-memory data source pages, sorts and filters for real and can simulate delays and errors. When a milestone builds the real page, its preview screen is deleted and recorded in the delete-zone of [PROGRESS.md](PROGRESS.md).
- **Preview-only messages** live in `messages/preview/{ro,ru,en}.json` and are merged into the client messages by the preview layout only; `src/i18n/request.ts` imports the app message files by explicit path so a template import cannot pull the preview files into the build. `pnpm i18n:check` checks both sets together.
- **Never in production:** preview routes use the `page.preview.tsx` extension, which `next.config` adds to `pageExtensions` only when `ENABLE_UI_PREVIEW=1` at build time; the preview layout also calls `notFound()` when the flag is off; lint stops real code importing `src/dev/`; and CI fails if the production build's route manifest or output contains preview routes, the marker string in the mock data, or a preview-only message key ([TESTING.md](TESTING.md)). An e2e test checks that a production server answers 404 for `/ui-preview`.

## 9. Coding standards

- Files and folders in kebab-case; a component with parts gets a folder (`index.tsx` composes, siblings hold parts, `types.ts` holds props).
- Variants with `cva`, class merging with `cn`; add a variant instead of overriding classes at call sites.
- Only tokens: no hex colours, no arbitrary pixel values (`w-[372px]`), no inline `style` for colour or spacing (lint rule).
- Icons only through `Icon` with Lucide; no other icon set.
- No `dangerouslySetInnerHTML` (lint rule).
- No new UI dependency without `search-first`, an ADR in [DECISIONS.md](DECISIONS.md) and its component in [UI-COMPONENTS.md](UI-COMPONENTS.md); a new UI framework also needs Max's approval. Fonts are self-hosted from Fontsource and listed in `THIRD_PARTY_NOTICES.md`: Inter Variable (body, [ADR-029](DECISIONS.md#adr-029)) and Space Grotesk 700 (headings, [ADR-035](DECISIONS.md#adr-035) v2).
- Component tests with Testing Library cover render, interaction, accessible name and the keyboard path ([TESTING.md](TESTING.md)).
