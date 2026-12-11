# UI Components

*Owner of: the component registry (location, source, supported properties, usage, status) for everything in `src/ui/`, and the record of which TailAdmin version each copied file came from (Source column; the copied version is v2.5.2 unless a row says otherwise). Visual rules and tokens: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md). Layers, import rules and forms: [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md). Status column: **planned** until the component exists in code with a test and a `/ui-preview` entry; then **built** with the phase or milestone that built it. Nothing here is built yet.*

## 1. Registry rules

1. **Look here first.** Before writing UI, search this registry and `/ui-preview`. Extend an existing component with a variant or prop before creating a new one.
2. **Build on demand.** A component is built when a real workflow in the current phase or milestone needs it (column "First needed"); entries for later milestones reserve the name and the shape, not the work.
3. **One entry per component.** Adding or changing a component updates its row, its `/ui-preview` section and its component test in the same change.
4. **No data, no modules.** Components in `src/ui/` take data through props, never fetch, never import from `src/modules/`. Module-specific UI lives in `modules/<m>/ui/` and composes these components.
5. **Source.** *TailAdmin* = copied from TailAdmin free and restyled through tokens; *lift.md* = built here by composing primitives. Prop names of copied primitives are kept for TailAdmin Pro compatibility.

## 2. Primitives (`src/ui/primitives/`)

| Component | Source | Key props | First needed | Status |
|---|---|---|---|---|
| `Button`, `IconButton` | TailAdmin | `variant` (`primary`, `secondary`, `ghost`, `danger`), `size` (`sm`, `md`, `lg`), `loading`, `iconLeft`, `iconRight` | Phase 2 | planned |
| `Input`, `Textarea` | TailAdmin | standard input props, `invalid`, `prefix`, `suffix` | Phase 2 | planned |
| `Select` | TailAdmin | `options`, `value`, `onChange`, `placeholder`, `invalid` | Phase 2 | planned |
| `Checkbox`, `Switch`, `RadioGroup` | TailAdmin | `checked`, `onCheckedChange`, `label`, `description` | Phase 2 | planned |
| `Field` | lift.md | `label`, `hint`, `error`, `required`, `children` (wires `id` and `aria-describedby`) | Phase 2 | planned |
| `Dialog` | TailAdmin (modal) | `open`, `onOpenChange`, `title`, `description`, `size` | Phase 2 | planned |
| `Drawer` | lift.md on base-ui `Dialog` | `open`, `onOpenChange`, `title`, `side` (`right`, `bottom`), `size` (`sm`, `md`), `footer` | Phase 2 | planned |
| `DropdownMenu`, `Popover`, `Tooltip` | TailAdmin | base-ui props | Phase 2 | planned |
| `Tabs` | TailAdmin | `items`, `value`, `onValueChange`; URL-synced variant | Phase 2 | planned |
| `Card` | TailAdmin | `title`, `actions`, `padding` (`none`, `md`) | Phase 2 | planned |
| `Badge` | TailAdmin | `tone` (semantic colour), `size` | Phase 2 | planned |
| `Alert` | TailAdmin | `tone`, `title`, `children`, `action` | Phase 2 | planned |
| `Toast` (`toast()` helper) | lift.md | `tone`, `title`, `description`, `action`; announced via `aria-live` | Phase 2 | planned |
| `Skeleton` | lift.md | `shape` (`line`, `block`, `circle`), `rows` | Phase 2 | planned |
| `Avatar` | TailAdmin | `name`, `src`, `size` | Phase 2 | planned |
| `Breadcrumbs` | TailAdmin | `items: {label, href}[]` | Phase 2 | planned |
| `Pagination` | TailAdmin | `nextCursor`, `onNext`, `onFirst` (keyset: forward and back to first; browser back for previous) | Phase 2 | planned |
| `Icon` | lift.md over Lucide | `icon` (a Lucide component), `size` (`sm` 16, `md` 20), `label` (omit when decorative) | Phase 2 | planned |
| `Chart` (`LineChart`, `BarChart`, `DonutChart`, `Sparkline`), in `src/ui/charts/` | lift.md wrapper on Recharts ([ADR-029](DECISIONS.md#adr-029)), styled like TailAdmin's charts through tokens | `series`, `categories`, `format` (`money`, `number`, `percent`), `height`; colours from tokens; localised tooltips; lazy-loaded client component; only `src/ui/charts/adapter.tsx` imports the library | Phase 3 | planned |

## 3. Layout (`src/ui/layout/`)

| Component | Source | Key props | First needed | Status |
|---|---|---|---|---|
| `BrandLogo` | lift.md, `src/ui/brand/` | `variant` (`full`, `mark`), `size`; temporary text logo "lift.md"; the only place the logo is defined ([ADR-031](DECISIONS.md#adr-031)) | Phase 2 | planned |
| `AppShell` | TailAdmin layout, adapted | `nav: NavGroup[]`, `user`, `permissions: ReadonlySet<string>`, `children` | Phase 2 | planned |
| `SidebarNav` | TailAdmin sidebar | `groups: {label, items: {label, href, icon, permission?, badge?}[]}[]`, `collapsed`, `onCollapsedChange`, `variant` (`docked`, or `overlay`: the drawer below `xl` that traps focus and closes on Esc) | Phase 2 | planned |
| `TopBar` | TailAdmin header | `breadcrumbs`, slots for search, notifications and the user menu | Phase 2 | planned |
| `GlobalSearch` | lift.md | `onSearch(query) => Promise<SearchResult[]>`; shortcuts `/` and `Ctrl/⌘ K`; results grouped by entity | Phase 2 (shell), M1 (real search) | planned |
| `NotificationBell` | lift.md | `unreadCount`, `items`, `onOpen`, `onMarkRead` | Phase 2 (shell), M2 (real data) | planned |
| `UserMenu` | TailAdmin dropdown | `user`; profile and settings links, theme and language switch, sign out | Phase 2 | planned |
| `MobileNav` | lift.md | `items` (at most 5), active route; bottom bar for field layouts | Phase 2 | planned |
| `PageHeader` | lift.md | `title`, `description`, `breadcrumbs`, `status` (a `StatusBadge`), `actions` (permission-filtered) | Phase 2 | planned |
| `FieldLayout` | lift.md | `title`, `backHref`, `stickyActions` | Phase 3 | planned |

Navigation is declared per module in `modules/<m>/ui/nav.ts` with the permission that shows each item; the shell merges the groups. Hiding an item is convenience only: the server checks permissions on every action ([SECURITY.md](SECURITY.md)).

## 4. Data display and tables (`src/ui/data/`)

### 4.1 `DataTable`

One table system for every module, built on TanStack Table v9 with TailAdmin's table styling. It never loads all rows; filter, sort and page state live in the URL, so views can be shared and bookmarked.

```tsx
<DataTable
  id="register.elevators"                 // key for saved preferences and views
  columns={elevatorColumns}               // ColumnDef<ElevatorRow>[]; meta: { align, numeric, minWidth, hideBelow, inCardMode }
  page={page}                             // Page<ElevatorRow> from the module query: { items, nextCursor } (docs/API.md)
  sort={{ multi: true }}
  filters={<ElevatorFilters />}           // rendered in FilterBar
  selection={{ bulkActions: [assignTechnician] }}
  rowHref={(r) => `/register/elevators/${r.id}`}
  emptyState={{ title: t('elevators.empty'), action: createButton }}
/>
```

| Capability | Phase or milestone | Notes |
|---|---|---|
| Server-side pagination (keyset), sorting including multi-column, global search, filters via `FilterBar` | Phase 2 | state in URL params |
| Column visibility, sticky header, row selection with a bulk-action bar | Phase 2 | |
| Compact and comfortable density | Phase 2 | `h-row-*` tokens |
| Loading skeleton, empty state, error state with retry | Phase 2 | |
| Card mode below `md` | Phase 2 | each column says whether it shows in card mode |
| Persisted user preferences (density, visible columns, widths, order) | Phase 2 (browser), M1 (server) | [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#7-user-preferences) |
| Column resizing and reordering | when a module needs it | deferred per Max's "progressively" |
| Saved views (named filter, sort and column sets) | M1 | stored per user |
| Export (CSV, XLSX) of the current filter | M2 | a worker job for large sets; respects permissions |
| Inline editing of single cells | when a workflow needs it (candidate: M2 spare-part prices) | same Zod schema as the form |

### 4.2 Other data components

| Component | Key props | First needed | Status |
|---|---|---|---|
| `FilterBar` | `search` (debounced 300 ms), `filters: FilterDef[]` (text, select, multi-select, date range, boolean), `onReset`; chips for active filters; bottom sheet on phones | Phase 2 | planned |
| `DescriptionList` | `items: {label, value}[]`, `columns` (1 to 3) | Phase 3 | planned |
| `KpiCard` | `label`, `value`, `format`, `delta`, `href` (each figure links to its list) | Phase 3 | planned |
| `StatusBadge` | `domain` (`statementVersion`, `payment`, `idlePeriod`, `sparePart`, `efactura`, `elevator`, `contract`), `status`; one map gives tone, label key and icon | Phase 2 | planned |
| `MoneyText` | `bani: bigint`, `currency` (`MDL`), `signDisplay`; `1 234,56 lei`, right-aligned, tabular, negatives in `danger` | Phase 2 | planned |
| `DateText` | `value`, `format` (`date`, `datetime`, `relative`); timezone `Europe/Chisinau` | Phase 2 | planned |
| `FinancialSummary` | `rows: {label, bani, emphasis?}[]` (net, VAT, total, paid, outstanding) | Phase 3 | planned |
| `Timeline` | `items: {at, actor, kind, summary, href?}[]`, keyset `loadMore`; elevator history and activity feeds | Phase 3 | planned |
| `AuditLog` | rows from the audit query for one entity, with a diff view | M1 | planned |
| `EmptyState`, `ErrorState` | `title`, `description`, `action`; the error view shows the translated problem `code` and the request id | Phase 2 | planned |

## 5. Forms and input (`src/ui/forms/`)

| Component | Key props | First needed | Status |
|---|---|---|---|
| `Form`, `FormField` | react-hook-form `form`, `name`, `label`, `hint`; renders `Field` and maps errors by code | Phase 2 | planned |
| `SearchableSelect` | `loadOptions(query)` or `options`, `value`, `onChange` | Phase 2 | planned |
| `MultiSelect` | as `SearchableSelect`, with `value: string[]` and chips | Phase 2 | planned |
| `DateInput`, `DateRangePicker` | TailAdmin's flatpickr picker with ro and ru locales (the native date input ignores `dd.MM.yyyy`); ranges are `[from, to)` with a "still ongoing" option and the exclusive end labelled "back in service on" | Phase 2 | planned |
| `MoneyInput` | edits MDL, emits integer bani; parses `1 234,56` to `123456`; never uses floats | Phase 2 | planned |
| `ConfirmDialog` | `title`, `description`, `confirmLabel`, `tone`, `requireReason`; required for destructive and money-changing actions | Phase 2 | planned |
| `UnsavedChangesGuard` | `when: boolean`; warns on route change and tab close | Phase 2 | planned |
| `ReasonField` | required reason for sensitive actions and corrections (at least 5 characters) | M1 | planned |
| `FileUploader` | presigned direct upload, progress, retry, IndexedDB queue for weak signal, camera capture; `accept` and `maxBytes` from [SECURITY.md](SECURITY.md); built on `react-dropzone` from TailAdmin | M2 (the M1 import uses a plain file input) | planned |
| `FileList`, `MediaGallery`, `DocumentPreview` | thumbnails; PDF and image preview in a drawer; downloads via `/api/v1/files/{id}` | M2 | planned |

## 6. Business patterns (`src/ui/patterns/`)

Compositions that keep CRUD screens the same in every module.

| Pattern | Composes | First needed | Status |
|---|---|---|---|
| `ListPage` | `PageHeader` + `FilterBar` + `DataTable` | Phase 3 | planned |
| `DetailPage` | `PageHeader` + summary grid (`DescriptionList`, `KpiCard`) + URL-synced `Tabs` | Phase 3 | planned |
| `EditDrawer` | `Drawer` + `Form` + `UnsavedChangesGuard`; quick edits | Phase 3 | planned |
| `FormPage` | `PageHeader` + `Form` within `w-form-max` + sticky actions; complex entities | Phase 3 | planned |
| `PermissionGate` | renders children only if the server-provided permission set has the code; cosmetic only | Phase 2 | planned |
| `ChecklistPanel` | blocking checklist items, each linking to its fix (billing period) | M2 | planned |
| `Comments` | thread with mentions and attachments | M4 | planned |
| `KanbanBoard` | columns, cards; dnd-kit with mouse, touch and keyboard ([ADR-032](DECISIONS.md#adr-032)) | M4 | planned |
| `SortableList` | reorderable list on dnd-kit (stages, checklist items, column order) | when needed | planned |
| `Calendar` | month and week views of visits or tasks; TailAdmin's FullCalendar is tried first when a workflow needs it | when needed | planned |

## 7. Usage examples

```tsx
// Money: never format bani by hand
<MoneyText bani={line.totalBani} />                        // "1 234,56 lei"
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
