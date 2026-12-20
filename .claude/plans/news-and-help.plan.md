# Plan: News, in-app Help and improvement requests

Status: confirmed by Max 2026-12-20 ("Строй"); merged as PR #159; step 1 built on `claude/project-thread-nfs7k2`. ADR-100 accepted.

**Ask (Max, 2026-12-20, thread "Add News and in-app Help to CRM"):** "Необходимо добавить Раздел Новости в Overview. Чтобы сразу было видно какие новые фишки добавлены в новую версию CRM или другие события. Я хочу чтобы в каждом окне CRM была вкладка справка, где можно посмотреть инструкции по данному модулю, с примерами скриншотами и полным пониманием как данное окно работает."

That is two things. (1) A News section on Overview that shows what is new in each CRM version and other company events. (2) A Help tab in every CRM window with instructions, screenshots and a full explanation of how that window works.

**Added by Max (2026-12-20 08:28 UTC):** "еще я бы кудато добавил - Запрос на Функцию или Модификацию, чтобы любой член отдела оперативно понимая как на самом деле работает процесс мог предложить как он это видит и эти улучшения можно было бы запланировать в след обнолении. Для Global Admin надо запланировать окно куда все эти запросы будут приходить." So (3): any staff member can request a new feature or a change, and the Global Admin gets a window where all requests arrive and can be planned into the next update.

**Max's decisions (2026-12-20):**
- Decision card "Где хранить и писать статьи справки?": **Both**. The base articles live in the code. Claude writes them in ro, ru and en with each change, and the screenshots are automatic. An administrator adds company notes on top in the CRM.
- Answers to the ideas list (08:28 UTC). News: the card on Overview and Home, yes. The three types, yes, but **who writes announcements and events, and how, must be clear from the start**. Audience per role, **no: all updates go in one news item**. CRM update notes written with each change, yes. The "What's new" window, yes. Important news to the bell and Telegram, yes. Help: **yes, but as a separate tab of the window, not a side drawer**, explaining everything with screenshots. Help centre with search, yes. The article structure, yes. Articles in the code, yes. Automatic screenshots, yes ("идеально было бы").

## What exists today (checked on `main` at f07ec5f)

- **Overview** (`/overview`, `reporting` module, M7) is shown only to holders of `reporting.overview.read` (management). **Home** (`/`) sends management to Overview and field roles to the phone home `/m`. Every other office role sees an empty "coming soon" placeholder. So a News card on Overview alone would miss most staff.
- **The app frame** (`(app)/_components/app-frame.tsx` with `src/ui/layout/app-shell.tsx`) wraps every office page: top bar with search, bell, user menu. `RouteTabs` exists in `@/ui` for tab rows.
- **82 pages** under `(app)`, `m` and `tg`. Many are list and detail pairs, so they need about **45 articles**.
- **Roles** (`platform/actor`): global_admin, admin, management, accounting, servicing, technician, projects, installation, sales, legal, procurement, installation_head.
- **Bell and Telegram notices** (`notifications`, ADR-097) and **files** (uploads) are ready to reuse.
- **No Markdown library**; Playwright 1.66 and seeded demo data exist.
- **Releases:** a production release is a PR from `main` into `production` (ADR-064); `package.json` version is `0.1.0`.
- OQ-08 (legislation-change tracking) is a separate question and stays open.

## Scope

### A. Help (Справка)

1. **A Help tab on every window.** Under the top bar, every page shows a tab row with two tabs: the window's own name, and **Справка / Ajutor / Help**. The Help tab replaces the window's content with the full article for that window, at full width, with its screenshots; the first tab brings the window back. The URL keeps the choice (`?tab=help`), so a help link can be sent to a colleague. The tab row is drawn by the app frame and the article is found from the current path by the help registry (the matching idea of `NavItem.matches`), so the 82 pages need no edits. Pages that already have their own tabs keep them below this row. On the phone (`/m`) the same two tabs sit in the field header.
2. **Help centre** at `/help`: search over all articles (titles and text, in the reader's language) and a table of contents by left-menu section. Each person sees only articles for pages they can open.
3. **One article structure** for every window:
   - What this window is for (two or three sentences).
   - Who sees it and who can change what (roles and permissions, in plain words).
   - The screen: a screenshot with numbered markers, and a numbered list of what each button, filter, column or field does.
   - How to: step-by-step scenarios ("How to confirm an elevator stop", "How to exclude stopped days from billing"), each with a screenshot where it helps.
   - Statuses and colours: what each status means and what moves it on.
   - Common mistakes and messages: what an error means and what to do.
   - Related windows (links).
   - **Company notes** (item 8), when an administrator wrote any.
   - At the bottom: **"Suggest an improvement to this window"** (part C), with the window filled in.
4. **Articles in the code, written by Claude** in ro, ru and en: one TypeScript file per article (`src/modules/help/articles/<id>.ts`) made of typed blocks (paragraph, steps, marker list, screenshot, status table, note, link). No new dependency, nothing to sanitise, and the build checks the structure. Long text stays out of `messages/*.json`.
5. **Automatic screenshots.** `pnpm help:screens` (Playwright) opens each article's pages on the seeded demo data, light theme, desktop size (phone size for field pages), in ro, ru and en, and saves JPEG files (Playwright's built-in `type: "jpeg"`, quality about 80) under `public/help/<article>/`. It records the box of each marked element (a `data-help="n"` attribute or a selector named in the article) in a JSON file, and the article draws the numbered circles over the picture, so they stay sharp in every language. Screenshots are re-taken when a change touches an article's page, not on every CI run, to save GitHub Actions minutes.
6. **Coverage test.** A unit test lists every `page.tsx` and fails if a page has no article and is not on the backlog list (`help/backlog.ts`), which may only shrink. A second test fails if an article names a missing screenshot or marker file or lacks a language.
7. **Small "i" hints** next to fields that need explaining (for example "Exclude from billing"): a Tooltip from `@/ui` whose text comes from the article.
8. **Company notes on an article.** Holders of `help.notes.manage` (Global Admin and Administrator) see "Add company note". Plain text with paragraphs and links, optional images through the files module, one or more languages (a missing one falls back to ro). Shown under the article as "Правила компании". Audited.

### B. News (Новости)

1. **Where it shows.** A "What's new" card on Overview (last 5 items) and the same card on Home for every office role, replacing the empty placeholder. Field roles see it on the phone home `/m`. A full page `/news` lists all items with filters by type and month, linked from the cards and the Overview group in the menu.
2. **Three types:**
   - **CRM update**: one news item per version with **all** its changes (Max: "все обновления в одной новости"), grouped by section of the menu (Servicing, Finance, …). Each change has a "How to use" link to its help article and, when it came from a request (part C), "suggested by <name>".
   - **Company event**: announcements, holiday hours, a big new client, meetings.
   - **Important**: pinned on top until its date, with an "I have read it" button; the author sees who has read it and who has not.
3. **Everyone sees the same news.** No filtering by role (Max: no).
4. **CRM update notes are written by Claude in the code.** Each PR that changes what users see adds its change lines in ro, ru and en to the version file `src/modules/news/releases/<version>.ts`. Being code, the lines appear when deployed. Between production releases the open version shows on crm.lift.md as "Next version (in testing)"; the release PR into `production` names it by date (for example "Version 2026.12.20") and starts the next file. A PR template line reminds about the note.
5. **Who writes company events and Important news, and how** (decided by Max 2026-12-20 on a decision card: "Руководство публикует, другие предлагают"):
   - **Publish directly:** Global Admin, Administrator and Management (`news.publish`).
   - **Propose:** every other staff member (`news.propose`). A proposal is the same form; it goes to the publishers as "waiting for approval" (bell), who publish it as is, edit it, or decline it with a reason; the author gets a bell notice either way.
   - **The form** (on `/news`, button "New news item"): type (Company event or Important), title and text in one language (others optional; a missing language shows the written one), optional picture, pinned until (Important only), publish now or at a date, save as draft. Every publish, edit, decline and removal is audited.
6. **"What's new" window once after an update.** The first page load after a new version reaches someone shows its changes in a dialog with "Got it" and "How to use" links, once per person.
7. **Unread marks:** a dot on the News link and the card while something is unread; read state per person.
8. **Important news also goes to the bell and Telegram** through the existing notices: a new kind "Company news" in Profile settings, on by default, following quiet hours.

### C. Improvement requests (Предложения по улучшению)

1. **Anyone can send one**, from: the bottom of every Help tab (the window filled in), the user menu ("Suggest an improvement"), the phone home, and the page `/suggestions` ("My suggestions"). Permission `suggestions.submit` for every staff role, field roles included.
2. **The form:** kind (**New feature** or **Change to an existing window**), the window or module (pre-filled from the Help tab, otherwise picked from the menu list), a short title, **how it works now**, **how you see it**, **why it helps** (time saved, fewer mistakes), how urgent it is for you (Low, Normal, High), and optional screenshots, files or a voice note (the existing uploader and voice recorder).
3. **The Global Admin's window**, Administration > **Improvement requests** (`/admin/suggestions`, `suggestions.manage`, Global Admin only by default): every request, newest first, with filters by status, window or module, department, author and kind, and a count of new ones in the menu. Opening a request shows it in full with a comment thread between the Global Admin and the author.
4. **Statuses:** New → Under review → Planned (for a chosen version) → In progress → Done (linked to the version's news, where it shows "suggested by …") or Declined (reason required) or Duplicate (link to the other request). The author gets a bell notice (and Telegram by their settings) on each status change and comment; the Global Admin gets one for each new request.
5. **Colleagues can support a request** ("+1, I need this too") so the Global Admin sees what matters to many. Every staff member sees the list of requests and their statuses on `/suggestions` (default; requests are about work, not private).
6. **Planning the next update.** The window has a "Planned for next version" view and **"Copy as task list"**, which gives the planned requests as text to paste into a Claude thread to plan and build them. Done requests then appear in that version's news.
7. Every status change, comment and plan change is audited.

**Not in scope (later, once A, B and C are in use):** guided interactive tours (would need a library such as driver.js, its own approval), video clips of key flows, a `/help` command in the Telegram bot, and an assistant that answers from the help articles.

## Design

- **Three new modules**, each with its own schema and `index.ts`: `help` (registry, articles, company notes), `news` (posts, reads, version files), `suggestions` (requests, comments, votes). `news` imports `@/modules/help` for article links and `@/modules/suggestions` only through its `index.ts` for "suggested by"; `help` and `suggestions` do not import `news`. All use `notifications`, `files` and `audit` through their `index.ts`.
- **Permissions:** `help.read`, `news.read`, `news.propose`, `suggestions.submit` for every staff role; `news.publish` for global_admin, admin and management; `help.notes.manage` for global_admin and admin; `suggestions.manage` for global_admin. All in `permission-coverage.test.ts`; services call `authorize(ctx, …)` first; an article is returned only if the reader may open its page.
- **Tables** (one migration per module):
  - `help.note (article_id, locale, body, images jsonb, updated_by, updated_at, PK (article_id, locale))`.
  - `news.post (id, kind check in ('event','important'), title jsonb, body jsonb, image_file_id, pinned_until date, publish_at, status check in ('draft','proposed','published','declined','archived'), decline_reason, author_id, published_by, created_at, updated_at)` and `news.read (user_id, item_key, read_at, PK (user_id, item_key))`, where `item_key` is `post:<id>` or `version:<name>`.
  - `suggestions.request (id, number, kind check in ('feature','change'), page_key, module, title, current_text, proposal_text, benefit_text, urgency check in ('low','normal','high'), status check in ('new','review','planned','in_progress','done','declined','duplicate'), planned_version, duplicate_of, decline_reason, author_id, department, created_at, updated_at)`, `suggestions.comment (id, request_id, author_id, body, created_at)`, `suggestions.vote (request_id, user_id, created_at, PK (request_id, user_id))`, `suggestions.attachment (request_id, file_id)`.
  - Version notes are not copied into the database; the feed merges them in memory with the posts.
- **Help tab:** the app frame renders the two-tab row (`RouteTabs`) and, for `?tab=help`, the server component `HelpArticle` (in `help/ui`, built only from `@/ui`) instead of the page's children. The marker overlay is a new `@/ui` component `ImageMarkers` (UI-COMPONENTS.md, `/ui-preview`).
- **Screenshots** in Git under `public/help/` as JPEG, about 60 to 120 KB each, roughly 20 to 35 MB in total once all articles exist; they can move to the S3 bucket later without changing the article format.
- **No new dependency.**

## Steps

1. Help module: registry, path matching, typed article format, the Help tab in the app frame and phone header, `/help` with search, coverage and file tests, backlog list. One sample article (Elevator Board). *(FRONTEND-ARCHITECTURE, UI-COMPONENTS, ARCHITECTURE, SECURITY)*
2. `pnpm help:screens` with markers JSON, `ImageMarkers`, screenshots for the sample article in three languages. *(TESTING, README)*
3. Improvement requests (part C): form, entry points, `/suggestions`, Administration > Improvement requests, statuses, comments, votes, notices, "Copy as task list". *(DATABASE, API, SECURITY, ARCHITECTURE)*
4. News (part B): tables, version files, feed, cards on Overview, Home and `/m`, `/news`, the form with publish and propose, approval, Important with read list, bell and Telegram kind, "What's new" dialog. The first version note announces News, Help and improvement requests.
5. Articles for the 15 most used windows: Elevator Board, Stops, Parts, Queries, Billing periods and statements, Receivables, Payments, Bank transactions and imports, Tasks, Clients and client, Elevators and elevator, Contracts, Projects board and project, Purchase requests, phone home and elevator page.
6. Company notes on articles (reuses the News text editor).
7. The remaining ~30 articles in batches of about ten, until the backlog is empty.
8. Gates: verification loop, code, security (permissions, text input, uploads) and database reviews, all checks, docs, PROGRESS, ECC audit under `docs/audits/`.

Each step is its own PR; Max sees each on crm.lift.md.

## Defaults used (say if you want otherwise)

1. Help tab row on every page, the article replacing the window's content; label "Справка / Ajutor / Help".
2. Screenshots in light theme, desktop width, all three languages.
3. News: Global Admin, Administrator and Management publish; everyone else proposes (Max decided, card 2026-12-20).
4. Company notes: Global Admin and Administrator. Improvement requests window: Global Admin only.
5. Every staff member sees all improvement requests and can support them.
6. Important news reaches the bell and Telegram; other news sends no notice.
7. A version is named by its production release date (2026.12.20).

## Risks

- **Articles going stale:** coverage test for new pages, "docs move with code" extended to help, the screenshot script; a changed page with an unchanged article is caught by the PR template line and review only.
- **Git size** from screenshots (see Design).
- **Help or requests revealing pages a role cannot open:** the registry checks page permission; tests cover it.
- **Work volume:** about 45 articles in 3 languages (steps 5 and 7).

## Acceptance criteria (copied to ROADMAP)

1. Every page under `(app)` and `m` has an article or is on the backlog list; the test fails for a new page without one. *(help coverage test)*
2. On any page the Help tab shows that page's article in the reader's language, and the URL keeps the tab; `/help` search finds articles in ro, ru and en. *(component tests, e2e `help.spec.ts`)*
3. Without a page's permission its article is hidden in the tab, search and `/help/<id>` (404). *(integration)*
4. `pnpm help:screens` produces every screenshot and marker file the articles name, in three languages. *(command result, file test)*
5. The 15 most used windows have full articles in three languages with screenshots. *(file test + Max reads three)*
6. Any staff member, field roles included, sends an improvement request from a Help tab with the window filled in; the Global Admin sees it in Improvement requests, moves it through the statuses, and the author gets a notice at each step; others can support it. *(integration + e2e)*
7. "Copy as task list" gives the planned requests as text; a done request shows "suggested by" in its version's news. *(unit + integration)*
8. One version news item lists all its changes; it appears once deployed; the "What's new" dialog shows it once per person. *(unit, integration, component)*
9. A publisher's news item shows on Overview, Home, `/m` and `/news`; a proposal waits for a publisher and its author hears the result; an Important item stays pinned, collects "I have read it", and reaches the bell and Telegram once. *(integration + e2e)*
10. Company notes show under their article; all changes in parts B and C and notes are audited; people without the rights are refused. *(integration, `permission-coverage.test.ts`)*
11. Standard gate green; reviews recorded; verification loop and ECC audit saved. *(CI, `docs/audits/NEWS-AND-HELP.md`)*
12. Live: Max opens Help on three windows, sends an improvement request and posts a test news item on crm.lift.md. *(Max)*
