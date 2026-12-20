# UI Components

*Owner of: the component registry (location, source, supported properties, usage, status) for everything in `src/ui/`, and the record of which TailAdmin version each copied file came from (Source column; the copied version is v2.5.2 unless a row says otherwise). Visual rules and tokens: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md). Layers, import rules and forms: [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md). Status column: **planned** until the component exists in code with a test and a `/ui-preview` entry; then **built** with the phase or milestone that built it. M0 built the rows marked **built (M0)**; the rest are reserved for later milestones.*

## 1. Registry rules

1. **Look here first.** Before writing UI, search this registry and `/ui-preview`. Extend an existing component with a variant or prop before creating a new one.
2. **Build on demand.** A component is built when a real workflow in the current phase or milestone needs it (column "First needed"); entries for later milestones reserve the name and the shape, not the work.
3. **One entry per component.** Adding or changing a component updates its row, its `/ui-preview` section and its component test in the same change.
4. **No data, no modules.** Components in `src/ui/` take data through props, never fetch, never import from `src/modules/`. Module-specific UI lives in `modules/<m>/ui/` and composes these components.
5. **Source.** *TailAdmin* = copied from TailAdmin free and restyled through tokens; *lift.md* = built here by composing primitives. Prop names of copied primitives are kept for TailAdmin Pro compatibility.

## 2. Primitives (`src/ui/primitives/`)

| Component | Source | Key props | First needed | Status |
|---|---|---|---|---|
| `Button`, `IconButton` | TailAdmin | `variant` (`primary`, `secondary`, `ghost`, `danger`), `size` (`sm`, `md`, `lg`), `loading`, `iconLeft`, `iconRight` | Phase 2 | built (M0) |
| `Input`, `Textarea` | TailAdmin | standard input props, `invalid`, `prefix`, `suffix` | Phase 2 | built (M0) |
| `Select` | TailAdmin | `options`, `value`, `onChange`, `placeholder`, `invalid` | Phase 2 | built (M0) |
| `Checkbox`, `Switch`, `RadioGroup` | TailAdmin | `checked`, `onCheckedChange`, `label`, `description` | Phase 2 | built (M0) |
| `Field` | lift.md | `label`, `hint`, `error`, `required`, `children` (wires `id` and `aria-describedby`) | Phase 2 | built (M0) |
| `Label` | lift.md | plain `<label>` props; used inside `Field` and on its own for compact controls (`src/ui/primitives/field.tsx`) | Phase 2 | built (M0) |
| `Separator` | lift.md | `orientation` (`horizontal`, `vertical`), `className`; renders `role="separator"` | Phase 2 | built (M0) |
| `Spinner` | lift.md over Lucide | `label` (when set: `role="status"` with that name; when omitted: decorative), `className`; stops spinning under reduced motion | Phase 2 | built (M0) |
| `Dialog` | TailAdmin (modal) | `open`, `onOpenChange`, `title`, `description`, `size` | Phase 2 | built (M0) |
| `Drawer` | lift.md on base-ui `Dialog` | `open`, `onOpenChange`, `title`, `side` (`right`, `left` for a navigation panel on phones, `bottom`), `size` (`sm`, `md`), `footer` | Phase 2 | built (M0) |
| `DropdownMenu` (with `DropdownMenuLinkItem` for entries that navigate, the app `Link` passed through `render`, and `DropdownMenuSub` + `DropdownMenuSubTrigger` for one row that opens its choices beside it, `value` showing the current one), `Popover`, `Tooltip` | TailAdmin | base-ui props | Phase 2 | built (M0) |
| `Tabs` | TailAdmin | `items`, `value`, `onValueChange`; URL-synced variant. Active tab: 2 px `primary` line under a semibold label (ADR-050) | Phase 2 | built (M0) |
| `Card` | TailAdmin | `title`, `actions`, `padding` (`none`, `md`) | Phase 2 | built (M0) |
| `Badge` | TailAdmin | `tone` (semantic colour; `primary` is solid blue with white text so it never reads as a tinted status), `size` | Phase 2 | built (M0) |
| `Alert` | TailAdmin | `tone`, `title`, `children`, `action` | Phase 2 | built (M0) |
| `Toast` (`toast()` helper) | lift.md | `tone`, `title`, `description`, `action`; announced via `aria-live`; the close button is a plain button (Base UI's `Toast.Close` is `aria-hidden` while focusable, an axe failure; fixed M2 phase 10) | Phase 2 | built (M0) |
| `ToastProvider` | lift.md over Base UI | `children`; mounted once in the app shell, shows at most 4 toasts bottom-left on desktop and at the top on phones, layered over dialogs and drawers (`z-60`) so a refused drawer action is never hidden behind the drawer, and placed away from the drawer footer (right side, bottom) so a toast never covers the next Save button (CRM revision 1) | Phase 2 | built (M0) |
| `ProgressBar` | lift.md | `value` (0 to 1, clamped), `label` (accessible name; show the numbers as text too); `role="progressbar"` with `aria-valuenow` in percent. Used by the state-register import page (Max 2026-12-13) | Phase 2 | built (company directory) |
| `Skeleton` | lift.md | `shape` (`line`, `block`, `circle`), `rows` | Phase 2 | built (M0) |
| `Avatar` | TailAdmin | `name`, `src`, `size`; white initials on solid blue | Phase 2 | built (M0) |
| `Breadcrumbs` | TailAdmin | `items: {label, href}[]` | Phase 2 | built (M0) |
| `Pagination` | TailAdmin | `nextCursor`, `onNext`, `onFirst` (keyset: forward and back to first; browser back for previous) | Phase 2 | built (M0) |
| `Icon` | lift.md over Lucide | `icon` (a Lucide component), `size` (`sm` 16, `md` 20), `label` (omit when decorative) | Phase 2 | built (M0) |
| `Chart` (`LineChart`, `BarChart`, `DonutChart`, `Sparkline`), in `src/ui/charts/` | lift.md wrapper on Recharts ([ADR-029](DECISIONS.md#adr-029)), styled like TailAdmin's charts through tokens | `series`, `categories`, `format` (`money`, `number`, `percent`), `height`; colours from tokens (`chart-1` to `chart-5`), a 1 px `chart-stroke` outline on every bar, donut segment and swatch; localised tooltips; lazy-loaded client component; only `src/ui/charts/adapter.tsx` imports the library | Phase 3 | built (M0) |
| `MapView`, `LocationPicker`, in `src/ui/map/` | lift.md wrapper on MapLibre GL ([ADR-071](DECISIONS.md#adr-071)) | `MapView`: `pins` (`id`, `lat`, `lon`, `state`: `working`, `stopped`, `unchecked`, `label`), `label`, `styles` (light and dark URLs from `@/platform/map`), `selectedId`, `onSelect`, `you` (own position), `height`, `fitKey` (a new value zooms to fit the pins shown then, for example after picking a locality; CRM revision 1). Clusters that turn red when any lift inside is stopped; pin state shown by colour and mark (dot, bar, question mark); colours read from tokens at runtime; loading and "could not be loaded" states; the page renders an accessible list of the same lifts. `LocationPicker`: one draggable marker, `value`, `onChange`. Lazy-loaded client components; only `src/ui/map/adapter.tsx` imports the library | Elevator map | built (phase 1) |

## 3. Layout (`src/ui/layout/`)

| Component | Source | Key props | First needed | Status |
|---|---|---|---|---|
| `BrandLogo` | lift.md, `src/ui/brand/` | `variant` (`full`, `mark`), `size` (`md` sidebar, `lg` sign-in pages, centred above the card); temporary text logo "lift.md"; the only place the logo is defined ([ADR-031](DECISIONS.md#adr-031)) | Phase 2 | built (M0) |
| `AppShell` | TailAdmin layout, adapted | `nav: NavGroup[]`, `user`, `permissions: ReadonlySet<string>`, `onSignOut?` (shows the menu item), `preferences?: PreferencesSync` (signed-in pages: theme, language, shell and table changes are saved per user; enables saved views), `children` | Phase 2 | built (M0; real app from M1 phase 6) |
| `SidebarNav` | TailAdmin sidebar | `groups: {id, label, icon?, foldable?, lead?, items: {label, href, icon, permission?, hiddenWith?, badge?, subgroup?}[]}[]`, `collapsed`, `onCollapsedChange`, `variant` (`docked`, or `overlay`: the drawer below `xl` that traps focus and closes on Esc). Chrome in a `dark` scope with its background from `chrome-sidebar` (steel in light, black in dark, ADR-050); the active item is solid blue with a white label. Sections fold (header button with `aria-expanded`/`aria-controls` and a chevron); a `foldable: false` section is always open and shows its items as top-level links with no heading; a `lead` section (Overview) shows its first item as a top-level link with a fold button beside it (`shell.toggleSection`), and its other items (Tasks, Mail, My Files, Shared Files) fold under it; only one section is open at a time (Max, 2026-12-13): opening one folds the others, and the fold animates (`.fold-panel`, `duration-slow`; folded pages stay mounted but `inert` and `aria-hidden`). Sections start folded (Max, 2026-12-14): the open section is the one the user clicked open on this page (none if they folded it), else the one holding the current page (not when that is a lead section's own first page), else, for a page with no menu item (a contract), the one section whose pages share its first path segment; nothing is saved between pages. Consecutive items with the same `subgroup` share a small heading; a section `icon` shows before its label, and `hiddenWith` hides an item from holders of that permission (Home for those whose home is the Overview). Section headers are plain-case rows with the section icon; an open section's pages hang on a vertical line under that icon, with their icons (subgroup headings on the same line). The collapse/expand button sits in the header beside the logo and keeps that row when docked, taking the logo's place. Docked to icons, the `foldable: false` section keeps its item icons, a `lead` section is one flyout with its first item's icon and every other section is one icon (highlighted when it holds the current page) that opens a non-modal `DropdownMenu` flyout on hover, click or Enter, with the section name, subgroup headings and its items ([ADR-067](DECISIONS.md#adr-067)) | Phase 2 | built (M0) |
| `TopBar` | TailAdmin header | `breadcrumbs`, slots for search, notifications and the user menu | Phase 2 | built (M0) |
| `GlobalSearch` | lift.md | `onSearch(query) => Promise<SearchResult[]>`; shortcuts `/` and `Ctrl/⌘ K`; results grouped by entity | Phase 2 (shell), M1 (real search) | built (M0) |
| `NotificationBell` | lift.md | `unreadCount`, `items`, `onOpen`, `onMarkRead` | Phase 2 (shell), M2 (real data) | built (M0) |
| `UserMenu` | TailAdmin dropdown | `user`; profile and settings links, theme and language switch, sign out | Phase 2 | built (M0) |
| `MobileNav` | lift.md | `items` (at most 5), active route; bottom bar for field layouts | Phase 2 | built (M0) |
| `PageHeader` | lift.md | `title`, `description`, `breadcrumbs`, `status` (a `StatusBadge`), `actions` (permission-filtered) | Phase 2 | built (M0) |
| `RouteTabs` | lift.md | `tabs` (`href`, `label`; only those the user may open), `label`; a tab strip of sibling pages as links, the current one `aria-current="page"`, nothing with fewer than two (ADR-067, 2026-12-19) | — | built (2026-12-19) |
| `FieldLayout` | lift.md | `title`, `backHref`, `stickyActions`, `headerActions` | Phase 3 | built (M0); since M2 phase 4 it includes the toast and tooltip providers; `headerActions` (2026-12-19) sits on the right of the top bar (the field home's account menu) |

Navigation is declared per module in `modules/<m>/ui/nav.ts` with the permission that shows each item; the shell merges the groups. Hiding an item is convenience only: the server checks permissions on every action ([SECURITY.md](SECURITY.md)).

## 4. Data display and tables (`src/ui/data/`)

### 4.1 `DataTable`

One table system for every module, built on TanStack Table v9 with TailAdmin's table styling. It never loads all rows; filter, sort and page state live in the URL, so views can be shared and bookmarked. For a short list the server sends whole (staff users, at most a few dozen), `runQuery(rows, state, spec)` applies the same state in memory (keyset paging, multi-sort, diacritic-insensitive search, filters; `src/ui/data/data-table/state/in-memory-query.ts`, also used by the preview screens). Long lists page in SQL.

```tsx
<DataTable
  tableId="register.elevators"            // key for saved preferences (visible columns)
  label={t("elevators.title")}            // accessible table name
  columns={columns}                       // DataTableColumn<Row>[]: id, header, cell, sortable, align, nowrap, hideable, defaultHidden, card
  page={page}                             // Page<Row> from the module query: { items, nextCursor } (docs/API.md)
  getRowId={(r) => r.id}
  state={state} onStateChange={setState}  // useTableUrlState(def): q, sort (multi), filters, cursor in the URL; its third value `pending` is true while a server page loads the new URL
  status={status} error={problem} onRetry={refetch}
  bulkActions={[{ id: "qr", label: t("printQr"), permission: "register.qr.manage", onRun }]}
  rowHref={(r) => `/register/elevators/${r.id}`}
  toolbar={<FilterBar state={state} onStateChange={setState} filters={filters} />}
  empty={{ title: t("elevators.empty"), action: createButton }}
/>
```

| Capability | Phase or milestone | Notes |
|---|---|---|
| Server-side pagination (keyset), sorting including multi-column, global search, filters via `FilterBar` | Phase 2 | state in URL params |
| Whole row is the link (CRM revision 1, [ADR-074](DECISIONS.md#adr-074)) | 2026-12-14 | With `rowHref`, a click anywhere in a table row follows the title cell's link (Ctrl/Cmd/Shift-click opens a new tab); buttons, links, inputs, checkboxes and menus inside the row keep their own click, and a text selection doesn't navigate. The row turns `primary-subtle` on hover and the title text blue. Still one link and one tab stop per row. Phone cards stretch the link over the card (`::after`, controls lifted with `z-1`). Table rows can't use the `::after` overlay: Safari ignores `position: relative` on `<tr>` (WebKit bug 240961), so the overlay covered the whole page and every click opened a statement (fixed 2026-12-14) |
| Column visibility, sticky header, row selection with a bulk-action bar | Phase 2 | The header sticks inside the table's own scroll area (`max-h-table`). The selection is cleared when the page, search, sort or filters change, so a bulk action only touches visible rows. Bulk actions without their permission are hidden. |
| Compact and comfortable density | Phase 2 | `h-row-*` tokens |
| Loading skeleton, empty state, error state with retry | Phase 2 | |
| Card mode below `md` | Phase 2 | each column says whether it shows in card mode |
| Persisted user preferences (density, visible columns, widths, order) | Phase 2 (browser), M1 (server) | [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#7-user-preferences) |
| Column resizing and reordering | when a module needs it | deferred per Max's "progressively" |
| Saved views (named filter, sort and column sets) | M1 | built M1 phase 7: the "Views" menu in the DataTable toolbar (`saved-views-menu.tsx`), shown only inside `PreferencesProvider`; applying a view sets search, sort, filters and hidden columns; the button names the view that matches the screen |
| Export (CSV, XLSX) of the current filter | M2 | a worker job for large sets; respects permissions |
| Inline editing of single cells | when a workflow needs it (candidate: M2 spare-part prices) | same Zod schema as the form |

### 4.2 Other data components

| Component | Key props | First needed | Status |
|---|---|---|---|
| `FilterBar` | `search` (debounced 300 ms; text typed while a slow search loads is kept, only a query changed from outside such as back or reset replaces it), `filters: FilterDef[]` (text, select, multi-select, date range, boolean), `onReset`; chips for active filters; bottom sheet on phones | Phase 2 | built (M0) |
| `DescriptionList` | `items: {label, value}[]`, `columns` (1 to 3) | Phase 3 | built (M0) |
| `KpiCard` | `label`, `value`, `format`, `delta`, `href` (each figure links to its list) | Phase 3 | built (M0) |
| `StatusBadge` | `domain` (`statementVersion`, `payment`, `idlePeriod`, `sparePart`, `efactura`, `elevator`, `contract`, `user`, `project`, `task`, `purchaseRequest`, `opportunity`, `specRequest`, `payrollMonth`, `company` (state-register status), `registerImport` (snapshot outcome), `registerSync` (import run phase), ...), `status`; one map gives tone, label key and icon | Phase 2 | built (M0) |
| `MoneyText` | `bani: bigint`, `currency` (`MDL`), `signDisplay`, `compact`; `1 234,56 lei`, right-aligned, tabular, negatives in `danger`. `compact` shows `783k lei` / `1,2M lei` (`formatMoneyCompact`: whole lei under 1 000, one decimal under 10k and for millions) with the exact amount as the tooltip, for dense summaries such as the Overview Cash Forecast (Max, 2026-12-14) | Phase 2 | built (M0) |
| `DateText` | `value`, `format` (`date`, `datetime`, `relative`, `list`: time today, "12 Dec" this year, else date); timezone `Europe/Chisinau` | Phase 2 | built (M0) |
| `FinancialSummary` | `rows: {label, bani, emphasis?}[]` (net, VAT, total, paid, outstanding) | Phase 3 | built (M0) |
| `Timeline` | `items: {at, actor, kind, summary, href?}[]`, keyset `loadMore`; elevator history and activity feeds | Phase 3 | built (M0) |
| `SafeHtmlFrame` | `html` (sanitized on the server), `title`, `showImages`; also `hasRemoteImages(html)`. Email HTML in a sandboxed iframe (no `allow-scripts`, CSP `default-src 'none'`, remote images only after "Show Images", links in a new tab), sized to its content ([ADR-065](DECISIONS.md#adr-065)) | M9 phase 4 | built (M9) |
| `PdfFrame` | `src` (same-origin URL serving the PDF inline), `title`, `openLabel`. A PDF drawn by pdf.js ([ADR-078](DECISIONS.md#adr-078)): pages on canvases at the frame's width, zoom 50% to 200%, page count, an "Open" link (new tab). The same in every browser and on phones, no Adobe or browser plug-in. Loads pdf.js only when shown; if pdf.js can't open the file, falls back to the browser's viewer in a frame. Give it `key={src}` if the src changes while mounted | statement PDF preview (2026-12-14) | built |
| `LabelPicture` | `label` (`LabelDrawing`: width and height in dots, texts, QRs as rows of modules), `title` (accessible name). An SVG picture of one printed sticker, white paper with black print in both themes like the real label; used on the Printers page and under "Send to QR Printer" ([ADR-072](DECISIONS.md#adr-072)) | QR printing | built |
| `MonthStrip` | `daysInMonth`, `lastDay?` (today; later days are future), `periods` (`fromDay`, `toDay`, `kind` `broken` or `other`, `excluded`), `label` (text summary, the strip is one `role="img"`), `size` `sm` or `md`. One cell per day: green in service, red broken, orange no power or another problem; solid when excluded from billing, striped (`day-billed-*` utilities) when still billed. `monthStripDays` is the pure day mapping. `/ui-preview` "Month strip, status tiles" ([ADR-077](DECISIONS.md#adr-077)) | Elevator Board | built |
| `StatusTile` | `state` (`in_service`, `out_broken`, `out_other`), `title`, `subtitle?`, `aside?`, `marker?`, `label` (full accessible name), `onClick`. A coloured button tile with a state icon, so colour is never the only signal; used on the Elevator Board's tile view ([ADR-077](DECISIONS.md#adr-077)) | Elevator Board | built |
| `RosterGrid` | `caption` (screen readers), `personHeading`, `days` (`iso`, `label`, `today`), `rows` (`id`, `name`), `cell(rowId, dayIso)`: a week table with a sticky person column, today tinted `primary-subtle`, horizontal scroll on narrow screens; the caller draws the cells ([ADR-081](DECISIONS.md#adr-081)); preview `roster-grid` | Rosters | built |
| `AuditLog` | rows from the audit query for one entity, with a diff view | M1 | planned |
| `EmptyState`, `ErrorState` | `title`, `description`, `action`; the error view shows the translated problem `code` and the request id | Phase 2 | built (M0) |

## 5. Forms and input (`src/ui/forms/`)

| Component | Key props | First needed | Status |
|---|---|---|---|
| `Form`, `FormField` | react-hook-form `form`, `name`, `label`, `hint`, `conditional` (required only together with another field: no "(optional)" mark; the schema's refine names the rule, e.g. a lead's prospect or client and building); renders `Field` and maps errors by code | Phase 2 | built (M0) |
| `SearchableSelect` | `options`, `value`, `onChange` (in-memory filtering; `loadOptions` was planned but never built: server search is `SearchCombobox`) | Phase 2 | built (M0) |
| `SearchCombobox` | `load(query) => Promise<T[]>` (debounced, `debounceMs` 300, from `minLength` 2), `toOption(item) => {key, label, hint?, detail?}`, `onSelect(item)`; status line for too short, searching, nothing found and failed; holds no form value (picking fills other fields), free text stays possible; `/ui-preview` forms screen, `src/ui/forms/search-combobox.test.tsx` | Company directory ([ADR-062](DECISIONS.md#adr-062)) | built |
| `LookupInput` | `value: LookupOption \| null` (`{key, label, hint?, values}`), `onChange`, `load(query)`; a `SearchCombobox` until something is picked, then the pick with a Clear button (focus goes back to the search box); the form value is the pick, and its `values` are the fields it sets. `SchemaFormDrawer` field kind `lookup` (`lookup: {load, clear, placeholder?}`) copies `values` (or `clear`) into the form; `/ui-preview` forms screen, `src/ui/forms/lookup-input.test.tsx` | Task links ([ADR-076](DECISIONS.md#adr-076), 2026-12-19) | built |
| `MultiSelect` | as `SearchableSelect`, with `value: string[]` and chips | Phase 2 | planned |
| `DateInput`, `DateRangePicker` | TailAdmin's flatpickr picker with ro and ru locales (the native date input ignores `dd.MM.yyyy`); ranges are `[from, to)` with a "still ongoing" option and the exclusive end labelled "back in service on" | Phase 2 | built (M0) |
| `MoneyInput` | edits MDL, emits integer bani; parses `1 234,56` to `123456`; never uses floats | Phase 2 | built (M0) |
| `sortByLabel` | sorts `{ label }` options alphabetically in any language (roles, types, statuses; ADR-044) | M1 | built (`ui/lib/sort-options.ts`) |
| `ConfirmDialog` | `title`, `description`, `confirmLabel`, `tone`, `requireReason` (5+ characters) or `askReason` (optional reason field); required for destructive and money-changing actions | Phase 2 | built (M0) |
| `UnsavedChangesGuard` | `when: boolean`; warns on route change and tab close | Phase 2 | built (M0) |
| `FormDrawer` | `open`, `onOpenChange`, `title`, `formId`, `submitLabel`, `submitting`, `dirty`; a `Drawer` holding one form with Cancel and submit in the footer, the unsaved-changes guard, and a confirm before closing a dirty form (Cancel, Esc or overlay) | M1 phase 9 | built (register forms) |
| `DataTable` scroll region (M2 phase 10) | the horizontal scroll container is a focusable `region` named by the table label, so keyboard users can scroll wide tables (axe `scrollable-region-focusable`) | M2 phase 10 | built |
| `SchemaFormDrawer`, `useActionRunner` | a `FormDrawer` whose fields are data (`FieldSpec`: text, email, tel, textarea, select, search, `lookup` (server search that sets other fields, 2026-12-19), date, month, money, int, checkbox, `files`, `password` (M2 phase 10: `type=password`, `autoComplete=new-password`)), validated with the action's Zod schema; problems land on fields or in a toast; `idempotent` sends a key; a `files` field (`upload: {purpose, accept, camera, maxFiles}`) uses `FileUploader` and holds the submit until uploads finish; a `rows` field (M4 phase 7: `rows: {fields, legend, add?}`) repeats sub-fields per row (`<name>.<i>.<field>`, `useFieldArray`) as a named group of fieldsets, with Add and Remove when `add` is given and the list's own error under it. `summary` (M6 phase 5) renders a live, polite status box under the fields from the current values. `lead` (company directory) renders content above the fields that may fill them (`FormFiller`: `values`, `setValues`), e.g. the New Client form's register search. `useActionRunner` runs an action from a `ConfirmDialog`; its success toast can be built from the action's result (`success: (data) => string`, since CRM revision 1) | M1 phase 9 as `RegisterForm`, moved to `@/ui` in M2 phase 4 | built |
| `useProblem` | returns `report(problem, setError?)`: field errors on the form when the problem names fields, otherwise a toast with `problems.<code>` (moved from `modules/identity/ui` in M1 phase 9) | M1 phase 6 | built |
| `callAction` | wraps a server action call: a throw (page older than the running deployment, so Next.js no longer knows the action id; or a network failure) becomes the problem `stale_page` or `network`, so forms never fail silently. `SchemaFormDrawer` and `useActionRunner` use it | Phase 5 (2026-12-14) | built |
| `useIdempotencyKey` | returns `withKey(values)` and `renew()`: one key per submission for actions marked idempotent; made on the first submit with `crypto.getRandomValues`, kept after a refusal, renewed after a success (FRONTEND-ARCHITECTURE section 4) | M2 phase 1 | built |
| `ReasonField` | required reason for sensitive actions and corrections (at least 5 characters) | M1 | planned |
| `FoldCard` | a card that folds under its title (native `details`/`summary`, chevron, `min-h-touch`), closed unless `defaultOpen`; the content mounts only while open, so a map inside sizes itself (Max 2026-12-14, phone lift page) | 2026-12-14 (`src/ui/primitives/fold-card.tsx`) | built |
| `FileUploader` | presigned direct upload (ADR-022): a native file input (no `react-dropzone`) and an optional camera button (`capture="environment"`); per file: SHA-256 in the browser, `POST /api/v1/uploads`, PUT with XHR progress, complete, then polls the check; retry and remove (remove cancels); `onChange({fileIds, busy})` gives the form the uploaded ids (a file still being checked counts). Props `purpose`, `accept`, `picker` (default on; off hides "Add files" so only the camera, voice or handed-over files remain, 2026-12-14), `camera`, `voice`, `maxFiles`, `hint`, `transport` (tests). `voice` (2026-12-14) adds `VoiceRecorder`: "Voice note" records from the microphone with the browser's `MediaRecorder` (no library; m4a on iPhone and Safari, webm on Chrome), shows a running clock with Stop and Discard, stops by itself after 5 minutes, frees the microphone on unmount, says so when the microphone is blocked, and is hidden where the browser can't record; the recording is uploaded like a picked file. `SchemaFormDrawer`'s `upload.voice` passes it on. `initialFiles` (2026-12-14) starts uploading files handed over when the uploader opens (a recording made from a page's own button), passed as `upload.initialFiles`; `VoiceRecorder` is exported from `@/ui` (prop `size`). Not yet: an IndexedDB queue for weak signal; Web Crypto needs https or localhost | M2 phase 3 (`src/ui/files`) | built |
| `FilePicker` | one file for a server-side upload (imports): a native file input shown as a secondary button, the chosen name read out (`aria-live`); the caller checks size and type and passes `error`. Used by the register and bank imports | M3 phase 4 (`src/ui/files`) | built |
| `useRefreshWhile` | `useRefreshWhile(working, { budgetMs?, maxDelayMs? })` refreshes the server page while a background job works (2 s growing to 10 s, gives up after `budgetMs`, about 5 minutes by default, and returns `true`). Used by the register and bank import pages, and the state-register import page (one hour, Max 2026-12-13) | M3 phase 4 (`src/ui/patterns`) | built |
| `FileList`, `MediaGallery`, `MediaViewer` | a list with type icon, size and download link; a gallery of photo and video thumbnails (`size`: `md` square grid, `sm` row of small thumbnails for cards) plus named PDF tiles that download; voice notes and other audio come first as cards with an inline `<audio controls>` player and, when the item has `transcript`, its text under a "Transcript" caption (2026-12-14). Photos and videos open in place in `MediaViewer` (a `Dialog`: previous/next buttons and arrow keys that wrap, "n of total", video autoplays, "Open original" link), never in a new tab (Max, 2026-12-13). Every link is `/api/v1/files/{id}` (`fileHref`) unless the item carries its own `href` (Files entries use `/api/v1/files/entries/{id}`, ADR-070); `formatBytes`. `/ui-preview` section `media` | M2 phase 3 (`src/ui/files`) | built |
| `DocumentPreview` | PDF and image preview in a drawer | later in M2 | planned |

## 6. Business patterns (`src/ui/patterns/`)

Compositions that keep CRUD screens the same in every module.

| Pattern | Composes | First needed | Status |
|---|---|---|---|
| `ListPage` | `PageHeader` + `FilterBar` + `DataTable` | Phase 3 | planned |
| `DetailPage` | `PageHeader` + summary grid (`DescriptionList`, `KpiCard`) + URL-synced `Tabs` | Phase 3 | planned |
| `EditDrawer` | `Drawer` + `Form` + `UnsavedChangesGuard`; quick edits | Phase 3 | planned |
| `FormPage` | `PageHeader` + `Form` within `w-form-max` + sticky actions; complex entities | Phase 3 | planned |
| `PermissionGate` | renders children only if the server-provided permission set has the code; cosmetic only | Phase 2 | built (M0) |
| `RoleEditor` (identity module) | a role's names (custom roles), sign-in class and permission checkboxes grouped by module, base permissions ticked and disabled, sensitive badges; read-only for Global Admin and for the editor's own role | M1 (ADR-045) | built (`/admin/roles/[code]`) |
| `PermissionMatrix` | permissions grouped by module: from role, individual grant or revoke (with reason, last day and author), result, and one action per row (grant, revoke, back to role default). A row can be `explicitOnly` (badge from `labels.explicitOnly`) or `locked` (no action). Labels and actions come from the caller; the server decides | M1 phase 6 | built (`/admin/users/[id]`) |
| Billing invoices and e-Factura (module, not `@/ui`): `InvoicesCard`, `EFacturaSettingsScreen` | `src/modules/billing/ui`; built from `DataTable`, `StatusBadge`, `Alert`, `ConfirmDialog`, `SchemaFormDrawer` | M2 phase 10 | built |
| Billing payments (module, not `@/ui`): `PaymentsScreen`, `PaymentScreen`, `ReceivablesScreen`, `ClientAccountScreen` | `src/modules/billing/ui/payments-screens.tsx`; built from `DataTable`, `FilterBar`, `StatusBadge` (new domains `receivable`, `paymentRecord`), `MoneyText`, `SchemaFormDrawer`, `ConfirmDialog`. Nav items accept a list of permissions (any of) | M2 phase 11 | built |
| Billing document emails (module): `DocumentEmailsCard` | `src/modules/billing/ui/document-emails-card.tsx`; sent-mail log (`DataTable`, `StatusBadge` new domain `delivery`: queued, sent, failed) and "Send to Clients" / "Send to Client" through `ConfirmDialog` with an idempotency key; on the month and statement pages | M8 phase 4 | built |
| Payroll screens (module, not `@/ui`): `PayrollMonthsScreen`, `PayrollMonthScreen`, `PayrollEmployeesScreen`, `PayrollSettingsScreen` | `src/modules/payroll/ui`; built from `DataTable`, `StatusBadge` (new domain `payrollMonth`: draft, approved, paid), `MoneyText`, `KpiCard`, `Alert`, `SchemaFormDrawer` (`money`, `date`, `int`, `select`), `ConfirmDialog` (reason for void and reopen) | M8 phase 7 | built |
| Projects screens (module, not `@/ui`): `ProjectsScreen`, `ProjectScreen`, `TaskDrawer`, `MyTasksScreen`, `ConfigurationCard` and `PermitsBoard` (ADR-080) | `src/modules/projects/ui`; built from `KanbanBoard`, `DataTable`, `Tabs`, `Timeline`, `DescriptionList`, `SchemaFormDrawer`, `ConfirmDialog`, `Drawer` | M4 phase 4 | built |
| Roster screen (module, not `@/ui`): `RosterScreen` | `src/modules/roster/ui/roster-screen.tsx`; built from `PageHeader`, `RosterGrid`, `Badge` (Planned, Visited, Missed, Cancelled), `IconButton` + `ConfirmDialog` (cancel with a reason), `SchemaFormDrawer` (Plan Visit with `search` fields; Assign Crew with a `rows` field), `EmptyState` | CRM revision 2 PR C | built |
| Sales contract page (module, not `@/ui`): `ContractScreen`; `milestoneRowsField` / `plannedBani` (shared milestone rows of offer approval and the New Sales Contract form) | `src/modules/sales/ui/contract-screen.tsx`, `milestone-fields.ts`; built from `PageHeader`, `Card`, `DescriptionList`, `DataTable`, `StatusBadge` (`salesContract`, `milestone`, `payment`), `EmptyState`, the shared `EditMilestonesDrawer` ([ADR-082](DECISIONS.md#adr-082)) | CRM revision 2 PR E | built |
| Queries search (module, not `@/ui`): `QueriesSearchBox`, `SearchResults`, `MediaGrid`, `VoiceNote`, `useLiveRefresh`, `useQueryParams` | `src/modules/telegram/ui/queries-search.tsx`; built from `Input`, `Button`, `Card`, `EmptyState`, `Alert`, `MediaGallery`, `DateText` ([ADR-084](DECISIONS.md#adr-084)) | CRM revision 2 PR G | built |
| Client messages (module, not `@/ui`): `ClientTemplatesScreen`, `ClientSendDrawer`, `ClientSendButton`, `NoticePrompt`, `ClientMessagesCard` | `src/modules/notifications/ui/client-templates-screen.tsx`, `client-message-parts.tsx`; built from `DataTable`, `SchemaFormDrawer` (summary = text preview), `Alert`, `Badge`, `Button`; pages compose them into billing, sales and projects screens through slots ([ADR-086](DECISIONS.md#adr-086)) | CRM revision 2 PR H2 | built |
| Deferrals list (module, not `@/ui`): `DeferralsList` | `src/modules/billing/ui/deferrals-list.tsx`; built from `DataTable`, `Badge`, `Button`, `ConfirmDialog`, `DateText` ([ADR-085](DECISIONS.md#adr-085)) | CRM revision 2 PR H | built |
| Tasks drawer (module, not `@/ui`): `TaskDrawer`, `priorityField`, `targetField` and `targetOption` (the "Elevator or Project" lookup of the New Task and Edit forms, 2026-12-19), `PRIORITY_TONE` | `src/modules/tasks/ui/task-drawer.tsx`; built from `Drawer`, `Badge`, `StatusBadge`, `DescriptionList`, `Textarea`, `SchemaFormDrawer` ([ADR-083](DECISIONS.md#adr-083)); `MyTasksScreen` (projects) removed | CRM revision 2 PR F | built |
| Sales screens (module, not `@/ui`): `SalesScreen`, `OpportunityScreen` | `src/modules/sales/ui`; built from `KanbanBoard` (a locked Won column), `DataTable`, `Tabs`, `Timeline`, `DescriptionList`, `StatusBadge` (`opportunity`, `specRequest`), `SchemaFormDrawer` (`money`, `search`, `files`), `ConfirmDialog`, `Card`; since CRM revision 2 PR A also `ElevatorSpecCard` and `ElevatorSpecSummary` (client specification blocks) and the shared lead form fields `leadFields` | M6 phase 3 | built |
| Company directory screens (module, not `@/ui`; [ADR-062](DECISIONS.md#adr-062)): `CompanyPicker`, `StateRegisterPanel`, `RegisterChangesScreen`, `CompanySearchScreen`, `CompanyDetailScreen` (register), `ImportReportScreen` (companydir); shared inside register: `CompanyRegisterDetails` (what the register says about a company: status with the raw role, leaders, founders and shares, activities, dates; used by the panel and the Company Search detail), `NewClientDrawer` (the New Client form, used by the Clients list and "Add as Client"), `NewClientBuildingDrawer` (the New Client fields plus the first building, used by Sales > Qualify > Add New Client) and `companyPrefill` (`client-fields.ts`, used by the picker and "Add as Client") | `src/modules/register/ui/company-picker.tsx`, `state-register-panel.tsx`, `register-changes-screen.tsx`, `company-register-details.tsx`, `company-search-screen.tsx`, `company-detail-screen.tsx`, `new-client-drawer.tsx`, `src/modules/companydir/ui/import-report-screen.tsx`; built from `SearchCombobox`, `Field`, `Alert`, `StatusBadge`, `DescriptionList`, `Dialog`, `Checkbox`, `DataTable` (with `runQuery`, or a server page), `FilterBar`, `SchemaFormDrawer`; tests `state-register.test.tsx`, `company-search.test.tsx`, `import-report-screen.test.tsx` | company directory | built |
| Procurement screens (module, not `@/ui`): `RequestsScreen`, `RequestScreen`, `SuppliersScreen`, `RequestDrawer`, `RequestMaterialsButton`, `RequestsCard` | `src/modules/procurement/ui`; built from `DataTable`, `Tabs`, `DescriptionList`, `StatusBadge` (`purchaseRequest`), `SchemaFormDrawer` (`rows` for request lines and receipts), `ConfirmDialog`, `Card`. `RequestsCard` also shows on the elevator and project pages; `ProjectScreen` takes it through a `materials` slot | M4 phase 7 | built |
| `ElevatorPhoto` (register module, not `@/ui`) | the lift's optional profile photo (Max, 2026-12-14): 16:9 image that opens in `MediaViewer`; for `register.elevator.photo`, Add/Change opens a `Dialog` with `FileUploader` (camera, one image) and Remove asks in a `ConfirmDialog`; renders nothing without a photo or the permission. Used on the desktop lift page (a Photo card) and at the top of the phone lift page | 2026-12-14 (`src/modules/register/ui/elevator-photo.tsx`) | built |
| Servicing screens (module, not `@/ui`): `ServicingHistory`, `FieldServicingButtons`, `OpenIdleNotice`, `IdleQueueScreen`, `PartsQueueScreen`, `StopStateChoice` (Broken / Out of Service, decides billing; ADR-077 amended 2026-12-15) | `src/modules/servicing/ui`; built from `Timeline`, `MediaGallery`, `StatusBadge`, `SchemaFormDrawer`, `ConfirmDialog`, `RadioGroup` | M2 phase 4 | built |
| `ChecklistPanel` | blocking checklist items, each linking to its fix (billing period) | M2 | planned |
| `Comments` | thread with mentions and attachments | M4 | planned |
| `KanbanBoard` | `src/ui/data/kanban-board.tsx`; own, on dnd-kit ([ADR-032](DECISIONS.md#adr-032)) | `columns`, `items`, `getId`, `getColumn`, `getLabel`, `renderCard`, `canMove?`, `onMove({id, columnId, index}) => Promise` (a rejection rolls the move back and is announced; resolving to `false` puts the card back quietly, for a step that asks first), `aria-label`; a column with `locked: true` is left out of the menu and refuses drops (M6 phase 3). Pointer (6 px), touch (200 ms hold) and keyboard sensors (Space or Enter picks up, arrows move, Escape cancels) with announcements in ro/ru/en (`ui.kanban`); every movable card also has a "Move" menu (up, down, to another column; focus returns to the card's menu after a move to another column). While a move is saved, dragging and the menu wait; a refused move is announced (`role=status`). The dragged card renders in a `DragOverlay`, so the scrolling board never clips it. Columns are labelled groups with a count; empty columns say so. The board region is focusable so keyboard users can scroll it. Keep `getId` and `getColumn` stable. `moveInLayout` is the pure layout step. `/ui-preview` "Kanban Board" with a "Fail Next Move" button for the rollback | M4 phase 3 | built (M4) |
| `SortableList` | reorderable list on dnd-kit (stages, checklist items, column order) | when needed | planned |
| `Calendar` | month, week, day and agenda views of tasks and meetings; FullCalendar 7 behind this wrapper, proposed in [tasks-calendar.plan.md](../.claude/plans/tasks-calendar.plan.md) (ADR-099) | Tasks calendar | planned |

## 7. Usage examples

```tsx
// Money: never format bani by hand
<MoneyText bani={line.totalBani} />                        // "1 234,56 lei"
<MoneyText bani={month.netBani} compact />                 // "783k lei", exact on hover
<FormField name="feeBani" label={t('fee')}><MoneyInput /></FormField>

// Status: one map for every domain status
<StatusBadge domain="statementVersion" status={v.status} />

// Destructive action: confirmation with a reason
<ConfirmDialog tone="danger" requireReason title={t('revoke.title')} onConfirm={(reason) => revoke({ id, reason })} />

// Permission-filtered action in a page header
<PageHeader
  title={t('clients.title')}
  actions={<PermissionGate code="register.client.write"><Button>{t('clients.new')}</Button></PermissionGate>}
/>
```
