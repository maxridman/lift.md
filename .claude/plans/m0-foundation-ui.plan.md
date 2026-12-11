# Plan: Foundation and UI approval (revised first milestone)

*Status: complete (approved by Max on 2026-12-11; screens approved in writing on 2026-12-11). Date: 2026-12-11.*

This plan covers phases 1–3 of Max's final instructions: project foundation, UI foundation and visual approval. The earlier plan for access, register and QR (`/mnt/project-files/plans/milestone-1-plan.md`, to be committed as `m1-access-register-qr.plan.md`) becomes M1. Milestone name, ADRs and open questions: [ADR-027](../../docs/DECISIONS.md#adr-027) and [ROADMAP.md](../../docs/ROADMAP.md#m0-foundation-and-ui). Business modules start only after Max signs off the UI.

The plan was made with ECC search-first and the ECC planner agent, then checked against the docs branch `claude/project-thread-591jxu`.

## Research findings (search-first, 2026-12-11)

- **TailAdmin Free fits the stack.** The Next.js template v2.5.2 (MIT) runs on Next 16, React 19, Tailwind 4, @base-ui/react, TanStack Table 9, react-hook-form, Zod and next-intl.
- **Pinned versions:** TypeScript 6.0.3, pnpm 12.29.0, next 16.5.1, lucide-react 1.90.0 (ISC), @fontsource-variable/inter 5.3.1 (OFL), next-themes 0.4.6 (MIT), @axe-core/playwright 4.14.1.
- **Inter Variable can be self-hosted.** The npm package ships woff2 files for Latin, Latin Extended, Cyrillic and Cyrillic Extended, including the optical-size axis. The app makes no Google Fonts requests.
- **ApexCharts has a licence condition.** TailAdmin's charts use ApexCharts. Version 8.10 is dual-licensed and free only for organisations with under $2M annual revenue (decision A).
- **No Docker in the dev sandbox.** The Postgres integration tests run in CI instead.

## 1. Scope

### In scope

**Foundation**
- A compatibility spike before anything else.
- Next 16.5.1, React 19, TypeScript 6.0.3 and pnpm 12.29.0.
- Tailwind 4, with TailAdmin Free adapted to the project.
- Docker Compose with Postgres 17, a Drizzle connection, a baseline migration and `/api/v1/health`.
- ESLint (including the layer-boundary rules), Prettier, Vitest with Testing Library, and Playwright with axe accessibility checks.
- GitHub Actions CI.

**Design system**
- Self-hosted Inter Variable.
- A token layer built from CSS variables and the Tailwind `@theme`.
- Light and dark modes.
- A lint rule that blocks raw colour and pixel values in components.

**App shell**
- A grouped sidebar that can be collapsed, with the state remembered.
- A top bar with breadcrumbs.
- Global search (Ctrl/Cmd+K) that searches navigation only for now.
- A notifications dropdown.
- A user menu with theme, language and density settings.
- A page-actions slot.
- A navigation drawer on mobile.
- Navigation and actions filtered by permission.

**Primitives** (TailAdmin's versions used first)
- Inputs: Button, Input, Textarea, Select, Checkbox, RadioGroup, Switch, DateInput and DateRangePicker.
- Display: Badge, StatusBadge, Alert, Card, Avatar, Tooltip and Tabs.
- Overlays: Dialog, Drawer (new), ConfirmDialog, DropdownMenu and Toast.
- States and navigation: Skeleton, EmptyState, ErrorState, Pagination and Breadcrumbs.

**Shared business components**
- MoneyText and MoneyInput (amounts in MDL, stored in bani).
- DateText, DescriptionList, PageHeader and FilterBar.
- KpiCard, and charts behind one `Chart` wrapper.

**DataTable (built now)**
- Server-side keyset pagination (`Page<T>` from docs/API.md).
- Sorting on several columns at once, plus global search.
- Basic filters for text, select and date range.
- Column visibility and a sticky header.
- Row selection with a bulk-action bar.
- Skeleton, empty and error states.
- Compact and comfortable density.
- Saved preferences, with the table state kept in the URL.

**Forms**
- React Hook Form and Zod, with localised validation messages.
- A warning before unsaved changes are lost.
- Confirmation before destructive actions.
- Quick editing in a side drawer.

**Languages**
- Romanian (the default), Russian and English, with the locale in the URL.
- The user's language choice is saved.
- Moldova date and MDL formats, in the Europe/Chisinau time zone.

**`/ui-preview` (development only)**
- A component showcase.
- Max's 8 screens plus 1 mobile technician screen, all with realistic data.
- A switcher to preview the app as different roles.

### Deferred (built when a module first needs it)

| Item | Reason |
|---|---|
| DataTable column resizing, column reordering, saved views, export, inline editing and an AND/OR filter builder | Max asked for these to come progressively. Export arrives with the register lists, and saved views need user accounts. |
| Searching records from the global search | Needs the real modules |
| A real notifications feed | Belongs to the notifications module |
| Login, real permission checks and preferences saved in the database | These come in the next milestone. A stub with the same interface stands in until then. |
| MinIO, Gotenberg and Mailpit in Compose | Added in the next milestone |
| TailAdmin's calendar, maps, carousel, drag-and-drop, dropzone and OTP input | No screen needs them yet. The OTP input and dropzone return with 2FA and file uploads. |
| Staging or production deployment | This is Max's phase 5. No hosting will be selected or purchased. |

## 2. Phases

Behaviour and pure logic follow TDD: tests are written before the code.

### Phase 1: Project foundation

1. **Compatibility spike.** Run TailAdmin v2.5.2 with our pinned versions until build, typecheck and the dev server all pass. Record the result in an ADR. If anything breaks, Max gets a go/no-go list.
2. **Repository setup.** Strict TypeScript and Node 24. The scripts are `dev`, `build`, `build:preview`, `typecheck`, `lint`, `format:check`, `test`, `test:e2e`, `test:visual`, `i18n:check` and `db:migrate`.
3. **Folder layers and boundary lint.**
   - Layers as in [FRONTEND-ARCHITECTURE.md](../../docs/FRONTEND-ARCHITECTURE.md#1-layers): `src/ui/{primitives,layout,data,forms,patterns,charts,theme}`, `src/modules/*/ui`, `src/platform` (env, db, money, dates, prefs, actor) and `src/dev/preview`.
   - Rules: `ui` may not import from layers above it, and only the `ui-preview` routes may import `src/dev`.
   - Tests first: lint fixtures that must fail and fixtures that must pass.
4. **Import TailAdmin.**
   - Copy its primitives, shell and theme into `src/ui`, keeping the MIT licence notice.
   - Delete the demo pages and assets.
   - Replace its inline SVG icons with Lucide.
   - Keep TailAdmin's names and prop shapes, so TailAdmin Pro components can be added later.
   - Record where each file came from in `docs/UI-COMPONENTS.md`.
5. **Docker and database.**
   - Compose with `postgres:17`.
   - A `.env.example`, environment variables validated with Zod, and a Drizzle connection.
   - A baseline migration that only enables extensions, plus a health route.
   - Tests first: environment validation; in CI, migrations run twice on an empty database; the health route reports the database as up.
6. **Code quality.** Prettier, lint-staged, Vitest with jsdom, and Playwright projects for desktop (1440 px) and mobile (390 px), each in light and dark.
7. **CI pipeline.**
   - Lint, format, typecheck, unit tests and the i18n check.
   - Database integration tests against Postgres 17.
   - A production build, followed by a check that it contains no preview code.
   - A preview build, followed by end-to-end, axe and visual tests in a pinned Playwright image.
   - gitleaks and `pnpm audit`.
   - On `main`: image build, Trivy scan and GHCR push (no deploy; docs/DEPLOYMENT.md section 8).

**Done when:** CI is green on an empty shell page, `docker compose up` followed by `pnpm db:migrate` works, and the spike ADR is merged.

### Phase 2: UI foundation

1. **Keep preview data out of production (built first).**
   - Preview pages use the `page.preview.tsx` file extension, which is compiled only when `ENABLE_UI_PREVIEW=1`.
   - The preview layout returns `notFound()` in production unless that flag is set.
   - The boundary lint stops real pages from importing the preview data.
   - In CI, `assert-no-preview` fails the build if the production route manifest contains `ui-preview`, or if any built file contains the marker string carried by the preview data.
   - This is how the project's "no mock data" rule is kept: the realistic data exists only in the preview and can never reach production.
2. **Typography.**
   - Self-hosted Inter, with optical sizing set to auto.
   - Tabular numerals for tables, KPIs, money and dates.
   - Tighter letter spacing on headings.
   - The type scale as tokens (size in px / weight): page heading 26/600, section heading 18/600, card heading 15/600, body 14/400, navigation 13/500, table 13/400, table header 12/500, form label 13/500, secondary text 12/400, KPI 32/600.
   - Tests: the computed styles match the scale, and Cyrillic text and Romanian diacritics render in Inter.
3. **Design tokens.**
   - Colours: primary, secondary, semantic, surfaces, text and borders, plus 2 shadow levels.
   - Sizes: spacing and radius; control heights 32, 36 and 40 px; table rows 32 px (compact) and 44 px (comfortable); top bar 56 px; sidebar 256 px open and 72 px collapsed.
   - Breakpoints, durations and easing curves.
   - Tailwind's default palette is reset, so only the tokens exist.
   - TailAdmin's token names are mapped to our variables, which keeps TailAdmin Pro compatible.
   - The look is neutral greys, 1 px borders and dense spacing, in the spirit of Apple, Linear and Stripe. Dark mode runs on next-themes.
4. **Token lint (tests first).** In components, the lint rejects hex, rgb and hsl colours, arbitrary Tailwind values, and pixel values in `style`. Raw values are allowed only in `src/ui/theme/tokens.css`, `theme.css` and `fonts.css`.
5. **Preferences store.**
   - One `PrefsStore` interface.
   - A cookie holds what the server needs for the first render: theme, collapsed sidebar, density and language.
   - Table preferences live in localStorage.
   - Once user accounts exist, a database adapter takes over without any component changes.
   - Tests: values survive a round trip; corrupt or outdated values fall back to defaults; the cookie stays under 4 KB.
6. **Permission stub and navigation config.**
   - `can(actor, code)` keeps the signature the real check will have later.
   - Permission codes are typed. The navigation config lists group, item, Lucide icon, permission and translation key.
   - Outside the preview there is no user, so nothing is shown. In the preview, a role switcher lets you view the app as each role in docs/SECURITY.md (`admin`, `accounting`, `servicing`, `technician`, `management`, ...).
   - Tests: hidden items and empty groups disappear, actions are filtered, and an unknown permission code fails the typecheck.
7. **App shell.**
   - Sidebar, top bar, breadcrumbs, global search, notifications menu, user menu, mobile navigation and page header.
   - Tests: the collapsed state is saved and survives a reload without a layout jump; the mobile drawer keeps keyboard focus inside it; Ctrl/Cmd+K opens search; breadcrumbs are built from the route.
8. **Languages.**
   - next-intl with message files for ro, ru and en.
   - CI checks that every language has the same keys and placeholders, and that Russian has all its plural forms.
   - Switching language keeps the user on the same page.
9. **Formatters.**
   - Money formatting and parsing, dates and date-times in Europe/Chisinau, numbers and percentages.
   - Tests check exact strings for ro-MD, ru-MD and en: negative amounts, 1 ban, very large amounts, a date across a daylight-saving change, and parsing "1 234,56" as 123456 bani. A property test checks that formatting and parsing round-trip.
10. **Primitives.**
    - Restyle TailAdmin's primitives with the tokens.
    - Add Drawer, ConfirmDialog and Toast, built on @base-ui/react.
    - Tests: cancel and Escape never run the action; focus returns to where it was; a loading button blocks a double submit; axe passes on every preview page.
11. **Forms.**
    - Form, FormField, MoneyInput, DateInput, an unsaved-changes guard, and a Zod error map built from the message files.
    - Tests: messages appear in all three languages; the guard catches both page reloads and in-app navigation; focus moves to the first error; errors are announced to screen readers.
12. **DataTable.**
    - Table state is kept in sync with the URL (page, size, multi-column sort, search, filters).
    - A DataSource contract, bulk-action bar, column visibility control, density switch and FilterBar.
    - Tests:
      - state survives a round trip through the URL;
      - bad URL parameters fall back to defaults;
      - changing the sort or a filter resets the page;
      - shift-click adds a second sort column;
      - preferences are saved;
      - the selection clears when filters change;
      - bulk actions are filtered by permission;
      - skeleton, empty and error states work, including retry;
      - the header stays sticky;
      - keyboard use works and `aria-sort` is set.

**Done when:** `/ui-preview` shows every component in light and dark and in all three languages, all tests pass, the production build contains no preview code, and the Phase 2 rows in UI-COMPONENTS.md are set to built.

### Phase 3: Visual approval

1. **Chart wrapper.**
   - Line, bar, donut and sparkline charts, using token colours, localised tooltips and dark mode.
   - Only one adapter file imports the chart library, and lint enforces this.
   - Library: Recharts (decision A answered, [ADR-029](../../docs/DECISIONS.md#adr-029)).
2. **Preview data.**
   - Written by hand and deterministic.
   - About 60 elevators at addresses in Chișinău and Bălți.
   - Clients with 13-digit IDNOs and MDL IBANs, and contacts with Romanian and Russian names.
   - Long names to test overflow, plus idle and broken-down statuses, visits, fees and receivables.
   - An in-memory DataSource that really pages, sorts and filters, with a switch to simulate delays and errors.
3. **Screens**, built only from shared components:
   1. Operations dashboard.
   2. Elevator registry.
   3. Elevator detail.
   4. Client registry.
   5. Client detail.
   6. Service management, with quick editing in a drawer.
   7. Financial overview.
   8. Create and edit forms for clients and elevators.
   9. Mobile technician elevator card.
4. **Quality checks.**
   - axe against WCAG 2.2 AA on every screen, in light and dark.
   - 36 visual baselines: 9 screens × light/dark × desktop/mobile.
   - An end-to-end test that switching role changes the navigation and actions.
   - No sideways scrolling at 390 px, except inside tables.
5. **Presentation.** A screenshot gallery and a walkthrough of the preview build, then one round of revisions. Feedback is recorded in PROGRESS.md.

**Done when:** Max approves in writing. His approval unlocks the business milestone.

## 3. Dependencies

**Order of work**
- The spike comes first.
- Preview isolation comes before any preview data exists.
- Typography comes before tokens, and tokens come before the token lint.
- Once tokens exist, the preferences store, languages and formatters can be built in parallel.
- The navigation config needs the preferences store.
- The shell needs the preferences store, navigation config and languages.
- Primitives, forms and the DataTable need tokens and formatters.
- Phase 3 needs all of Phase 2. Charts use Recharts (ADR-029).

**New packages**

| Package | Why it's needed |
|---|---|
| lucide-react | Named by Max |
| @fontsource-variable/inter | Self-hosted Inter |
| next-themes | Dark mode without a flash of the wrong theme |
| @axe-core/playwright | Accessibility checks |
| @testing-library/react, jsdom | Component tests |
| recharts | Charts (ADR-029) |

## 4. Acceptance criteria

- [ ] The shell, the language and theme switchers, and the DataTable features built now all work on the preview screens.
- [ ] Every screen is complete in light and dark, and in ro, ru and en, with Moldova formats.
- [ ] Forms show localised validation, warn about unsaved changes, confirm destructive actions and support quick editing in a drawer.
- [ ] No raw colour or pixel values appear outside the token files.
- [ ] CI is green:
  - build, the no-preview check, typecheck, lint, formatting and translation-key parity;
  - unit and component tests, with coverage of 90% or more on formatters, preferences, the permission stub and the table state;
  - the Postgres 17 migration test;
  - end-to-end tests, axe with no serious or critical issues, and the 36 visual baselines;
  - gitleaks and `pnpm audit`;
  - licence notices for TailAdmin, Inter and Lucide.
- [ ] The docs are updated: DESIGN-SYSTEM.md, UI-COMPONENTS.md (the component registry), FRONTEND-ARCHITECTURE.md, PROGRESS.md and the ADRs.
- [ ] Max approves every screen in writing, in light and dark, on desktop and mobile.

## 5. Conflicts with the current docs

Resolved in the docs on 2026-12-11 (ADR-026 to ADR-030); kept here for the record.

1. DESIGN-SYSTEM.md section 10 drops English and leaves out TailAdmin's charts and flatpickr. Max now requires English and wants the TailAdmin charts reused.
2. ARCHITECTURE.md lists only ro and ru, says English is not planned, and still names shadcn/ui in places.
3. ROADMAP.md puts access, register and QR in M1. That work now comes after this milestone (see decision B).
4. The testing docs have no accessibility or visual-regression level. This plan adds both.

## 6. Decisions for Max

Where each one is tracked (all answered by Max on 2026-12-11): A is Recharts ([ADR-029](../../docs/DECISIONS.md#adr-029)); B is decided ([ADR-027](../../docs/DECISIONS.md#adr-027)); C is [ADR-026](../../docs/DECISIONS.md#adr-026); D is in [ROADMAP.md](../../docs/ROADMAP.md#phase-3-visual-approval); E is [ADR-031](../../docs/DECISIONS.md#adr-031) (accent `#0466C8`, temporary text logo); F is [ADR-029](../../docs/DECISIONS.md#adr-029); G is in scope.

| # | Decision | Proposed default |
|---|---|---|
| A | **Charts.** ApexCharts is free only for companies with under $2M annual revenue. Either confirm lift.md qualifies, or approve Recharts (MIT). | Recharts. It avoids a yearly licence check, and the chart wrapper keeps a later switch cheap. |
| B | **Naming.** What to call this milestone. | "M0 Foundation and UI", so that M1–M8 keep their meaning across the docs. |
| C | **Formats in the English UI.** | Keep dd.MM.yyyy dates and MDL amounts in every language. |
| D | **How Max reviews the screens.** | A screenshot gallery plus a live walkthrough of the preview build. A hosted preview only once staging is approved. |
| E | **Brand colour and logo.** | A neutral palette with one provisional blue accent, which is a single token to change later. |
| F | **Date picker.** | TailAdmin's flatpickr picker with Romanian and Russian locales, because the browser's native date input ignores dd.MM.yyyy. |
| G | **A 9th screen for mobile technicians.** | Include it, since the QR page will build on it. |
