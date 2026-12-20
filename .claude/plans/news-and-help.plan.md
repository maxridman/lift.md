# Plan: News feed and in-app Help

Status: proposed 2026-12-20, awaiting Max's confirmation. ADR-100 proposed.

**Ask (Max, 2026-12-20, thread "Add News and in-app Help to CRM"):** "Необходимо добавить Раздел Новости в Overview. Чтобы сразу было видно какие новые фишки добавлены в новую версию CRM или другие события. Я хочу чтобы в каждом окне CRM была вкладка справка, где можно посмотреть инструкции по данному модулю, с примерами скриншотами и полным пониманием как данное окно работает."

That means two things. (1) A News section on Overview that shows what is new in each CRM version and other company events. (2) A Help tab in every CRM window with instructions, screenshots and a full explanation of how that window works.

**Decided by Max (2026-12-20, decision card "Где хранить и писать статьи справки?"): "Both".** The base help articles live in the code. Claude writes them in ro, ru and en with each change, and the screenshots are made automatically. On top of each article, an administrator can add the company's own notes in the CRM, using the same editor as News.

## What exists today (checked on `main` at f07ec5f)

- **Overview** (`/overview`, `reporting` module, M7) is shown only to holders of `reporting.overview.read` (management). **Home** (`/`) sends management to Overview and field roles to the phone home `/m`. Every other office role (accountant, Head of Servicing, project manager, procurement) sees an empty "coming soon" placeholder. So a News card on Overview alone would miss most staff.
- **The app top bar** (`src/ui/layout/app-shell.tsx`, used by `(app)/_components/app-frame.tsx`) holds search, the bell and the user menu on every page. `PageHeader` is set per page.
- **82 pages** under `(app)`, `m` and `tg`. Many are list and detail pairs (clients and a client, contracts and a contract), so they need about **45 articles**, not 82.
- **Bell and Telegram notices** (`notifications`, ADR-097): any module can notify users or permission holders, and the notice also reaches Telegram according to each person's settings.
- **No Markdown library** in `package.json`. `sanitize-html` is there (used by mail). Playwright 1.66 is there, along with the seeded demo data that the e2e suites use.
- **Releases:** a production release is a PR from `main` into `production` (ADR-064). The `package.json` version is still `0.1.0`.
- OQ-08 ("automatic tracking of legislation changes: news feed?") is a separate question and stays open. This plan does not answer it.

## Scope

### A. Help (Справка)

1. **A Help button on every window.** A "?" button labelled "Справка / Ajutor / Help" in the top bar, next to the bell. It opens a side drawer with the article for the current page, so you never leave the page. The help registry finds the article from the current path (the same matching idea as `NavItem.matches`), so none of the 82 pages need edits. The drawer has "Open full page", which goes to `/help/<article>`. On the phone (`/m`) the button sits in the field header.
2. **Help centre** at `/help`. It has search over all articles (titles and text, in the reader's language) and a table of contents that follows the left-menu sections. Each person sees only articles for pages they can open (the same permission as the page).
3. **One article structure**, so every window is explained the same way:
   - What this window is for, in two or three sentences.
   - Who sees it and who can change what (roles and permissions, in plain words).
   - The screen: a screenshot with numbered markers, and a numbered list saying what each button, filter, column or field does.
   - How to: step-by-step scenarios ("How to confirm an elevator stop", "How to exclude stopped days from billing"), each with its own screenshot where it helps.
   - Statuses and colours: what each status means and what moves it to the next one.
   - Common mistakes and messages: what an error means and what to do about it.
   - Related windows (links).
   - **Company notes** from the CRM (see item 8), when an administrator has written any.
4. **Articles in the code, written by Claude** in ro, ru and en. Each article is one TypeScript file (`src/modules/help/articles/<id>.ts`) made of typed blocks (paragraph, steps, marker list, screenshot, status table, note, link). Typed blocks are used instead of Markdown because they need no new dependency, there is nothing to sanitise, and the build checks the structure. The long text stays out of `messages/*.json`.
5. **Automatic screenshots.** The Playwright script `pnpm help:screens` opens each article's pages on the seeded demo data, in light theme, at desktop size (phone size for field pages), in ro, ru and en. It saves JPEG files (Playwright's built-in `type: "jpeg"`, quality about 80) under `public/help/<article>/`. Markers are not drawn into the picture. Instead, the script records the box of each marked element (found by a `data-help="n"` attribute or by a selector named in the article) in a small JSON file, and the drawer draws the numbered circles over the picture, so they stay sharp in every language. Screenshots are re-taken when a change touches an article's page (part of "docs move with code"), not on every CI run, to save GitHub Actions minutes on the private repo.
6. **Coverage test.** A unit test lists every `page.tsx` and fails if a page has no article and is not on the written backlog list (`help/backlog.ts`). The backlog may only shrink, so a new page cannot ship without an article. A second test fails if an article names a screenshot or marker file that does not exist, or is missing one of the three languages.
7. **Small "i" hints** next to fields that need explaining, for example "Exclude from billing" and fee proration. Each hint is a Tooltip from `@/ui` whose text comes from the article, so the wording lives in one place.
8. **Company notes on an article.** Holders of `help.notes.manage` (Global Admin and Administrator by default) see "Add company note" on the article. A note is plain text with paragraphs and links, plus optional images stored through the files module, in one or more languages (a missing language falls back to ro). It appears under the article in a box titled "Правила компании". Every change writes an audit row.

### B. News (Новости)

1. **Where it shows.** A "What's new" card on Overview (the last 5 items). The same card goes on Home for every office role and replaces the empty placeholder there. Field roles get it on the phone home `/m`, with only the items meant for them. A full page, `/news`, has all items with filters by type and month, and is linked from the cards and from the Overview group in the menu.
2. **Three types:**
   - **CRM update**: what changed in a version. Each line has a "How to use" link to its help article.
   - **Company event**: announcements, holiday hours, a big new client, meetings.
   - **Important**: pinned on top until it expires, with an "I have read it" button. The author sees who has read it and who has not.
3. **Audience.** Each item is for everyone or for chosen roles. Technicians see only changes to the phone and the Telegram bot, and accounting sees billing changes. Each CRM update line lists the roles it concerns.
4. **Claude writes the CRM update notes in the code.** Each PR that changes what users see adds a short note in ro, ru and en to `src/modules/news/releases/<date>-<slug>.ts`, saying what changed, for whom, and linking the help article. Because the note is code, it appears exactly when its change is deployed: on crm.lift.md at merge, and in production with the release PR. A release PR into `production` groups the notes since the last release under one version, named by date (for example "Version 2026.12.20"). A checklist line in the PR template is a reminder to add the note.
5. **Company news is written in the CRM** by holders of `news.manage` (Global Admin and Administrator by default). An item has a title, text (the same editor as company notes), an optional picture, a type, an audience, an optional pinned-until date, and either publish now or publish at a date. Drafts are possible. Every change writes an audit row.
6. **A "What's new" window once after an update.** The first time someone loads a page after a new CRM update reaches them, a dialog lists the unread update notes for their roles, with "Got it" and "How to use" links. It never shows twice for the same notes.
7. **Unread marks.** A small dot on the News menu link and on the card while something is unread. Read state is kept per person.
8. **Important news also goes to the bell and Telegram** through the existing notices. It gets a new kind in Profile settings, "Company news", on by default, and it follows each person's quiet hours.

**Not in scope (later, once A and B are in use):** guided interactive tours that highlight elements one by one (these need a library such as driver.js, which is a new dependency and needs its own approval); short GIF or video clips of key flows; a "Did this help? / Report a problem" button that creates a task for the developer; a `/help` command in the Telegram bot; and an assistant that answers questions from the help articles. They go to the backlog in memory.

## Design

- **Two new modules**, each with its own schema and `index.ts`: `help` (registry, articles, company notes) and `news` (posts, reads, release notes). `news` imports `@/modules/help` only for article links, and `help` imports nothing from `news`. Both use `@/modules/notifications` and `@/modules/files` through their `index.ts`.
- **Permissions:** `help.read` and `news.read` for every staff role, field roles included. `help.notes.manage` and `news.manage` for Global Admin and Administrator. All four are added to `permission-coverage.test.ts`. Services call `authorize(ctx, …)` first. An article is returned only if the reader may open its page (the registry stores each article's page permission).
- **Tables** (one migration):
  - `help.note (article_id text, locale text, body text, images jsonb, updated_by, updated_at, PK (article_id, locale))`.
  - `news.post (id, kind text check in ('event','important'), title jsonb {ro,ru,en}, body jsonb, image_file_id, audience_roles text[] NULL = everyone, pinned_until date, publish_at timestamptz, status text check in ('draft','published','archived'), created_by, created_at, updated_at)`.
  - `news.read (user_id, item_key text, read_at, PK (user_id, item_key))`. The `item_key` is `post:<id>` or `release:<slug>`, so code notes and database posts share one read table.
  - Update notes are not copied into the database. The feed merges them in memory with the database posts, sorted by date (a few hundred items at most).
- **Help rendering:** the server component `HelpArticle` (in `help/ui`, built only from `@/ui`: Drawer, Card, Badge, Tooltip, Tabs) renders the typed blocks. The drawer loads the article by path through a server action. The marker overlay is a small new `@/ui` component, `ImageMarkers`, which is added to UI-COMPONENTS.md and `/ui-preview`.
- **Screenshots** are stored in Git under `public/help/` as JPEG, about 60 to 120 KB each, with one to three per article and language. That is roughly 20 to 35 MB once all articles exist. If it grows too much, the files move to the S3 bucket later without changing the article format.
- **i18n:** UI words (buttons, headings, empty states) go in `messages/*.json`. Article and note text lives in the article files and the database.
- **No new dependency.** Playwright is already a dev dependency, and its built-in JPEG output needs no converter.

## Steps

1. Help module skeleton: the registry, path matching, the typed article format, the drawer and top-bar button, the `/help` centre with search, the coverage and file tests, and a backlog list with all current pages. One sample article (Elevator Board) proves the format. *(Docs: FRONTEND-ARCHITECTURE, UI-COMPONENTS, ARCHITECTURE, SECURITY)*
2. The screenshot script `pnpm help:screens` with the markers JSON, the `ImageMarkers` component, and screenshots for the sample article in three languages. *(Docs: TESTING, README)*
3. Articles for the 15 most used windows, in this order: Elevator Board, Stops (idle periods), Parts, Queries, Billing periods and statements, Receivables, Payments, Bank transactions and imports, Tasks, Clients and client, Elevators and elevator, Contracts, Projects board and project, Purchase requests, and the phone home and elevator page (`/m`).
4. News module: the tables; release notes in code; the feed (merge, audience, reads); cards on Overview, Home and `/m`; the `/news` page; the editor for company news; Important items with "I have read it" and the read list; the bell and Telegram kind; and the "What's new" dialog. The first release note is "News and Help are here". *(Docs: DATABASE, API, SECURITY, ARCHITECTURE)*
5. Company notes on help articles, reusing the News editor.
6. The remaining ~30 articles in batches of about ten, each batch its own PR, until the backlog list is empty.
7. Gates: verification loop, code review, security review (permissions, editor input, file upload), database review, all checks, docs, PROGRESS, and an ECC audit under `docs/audits/`.

Steps 1 to 5 can merge as separate PRs, and Max sees each one on crm.lift.md.

## Defaults used (say if you want otherwise)

1. The Help button sits in the top bar of every page rather than as a tab inside each page. It is one place and works on all 82 pages without editing them. Its label is "Справка / Ajutor / Help".
2. Screenshots in light theme only, at desktop width, in all three languages.
3. Company news and company notes are written by the Global Admin and Administrator roles. Others can be given the right on the Roles page.
4. Field roles see news only on the phone home, and only items aimed at them.
5. Important news reaches the bell and Telegram. Other news sends no notice.
6. A version is named by its release date (2026.12.20), not by a number like 1.2.3.

## Risks

- **Articles going stale.** The coverage test catches new pages, the "docs move with code" rule now covers help articles too, and the screenshot script refreshes the pictures. A changed page with an unchanged article is not caught automatically. The PR template line and code review catch it.
- **Git size** from the screenshots (see Design).
- **Help revealing pages a role cannot open.** The registry checks the page permission, and a test covers it.
- **Work volume.** About 45 articles in 3 languages. Steps 3 and 6 are the bulk, and the first 15 articles cover the daily work.

## Acceptance criteria (copied to ROADMAP)

1. Every page under `(app)` and `m` has an article or is on the backlog list, and the test fails for a new page without one. *(help coverage test)*
2. On any page, Help opens the drawer with that page's article in the reader's language. `/help` search finds an article by a word from its text in ro, ru and en. *(component tests, e2e `help.spec.ts`)*
3. A person without a page's permission does not see its article in the drawer, in search or at `/help/<id>` (404). *(integration)*
4. `pnpm help:screens` produces every screenshot and marker file the articles name, in three languages, and the file test passes. *(command result)*
5. The first 15 windows (step 3) have full articles in ro, ru and en with screenshots. *(file test, plus Max reads three of them)*
6. A CRM update note in the code appears in the feed only for its roles, once deployed. The "What's new" dialog shows it once per person. *(unit, integration and component tests)*
7. A company news item written in the CRM shows on Overview, Home and `/news` for its audience. An Important item stays pinned until its date, asks for "I have read it", lets the author see who read it, and reaches the bell and Telegram once. *(integration + e2e)*
8. A company note added to an article shows under it. News and note changes write audit rows. People without `news.manage` or `help.notes.manage` are refused. *(integration, `permission-coverage.test.ts`)*
9. The standard gate is green, reviews are recorded, and the verification loop and ECC audit are saved. *(CI, `docs/audits/NEWS-AND-HELP.md`)*
10. Live: Max opens Help on three windows and posts a test news item on crm.lift.md. *(Max)*
