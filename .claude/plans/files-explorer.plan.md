# Plan: Files with a folder tree, clearer rights and external links

**Status:** confirmed by Max 2026-12-27 (card option "Build, the admin sees everything"); steps 1 to 4 live (#196 to #199, #201), step 5 (gates and audit) done. Decision record: [ADR-111](../../docs/DECISIONS.md#adr-111), which changes [ADR-070](../../docs/DECISIONS.md#adr-070).

**Asked by Max (2026-12-27, in Russian):** remove the stacked tabs; sections on the left as in Windows, showing the main shared folders; whoever creates a folder in the shared section gives single people the right to read, edit or delete; the Global Admin sees everything; links with a password and an expiry date to share downloads with outside organisations.

## 1. What exists today (checked in the repo, `830ffc3`)

| Need | State |
|---|---|
| Rights by the folder's creator | Built. Set on a shared **top** folder, hold for everything inside: `read`, `write`, `manage`. `write` includes deleting, so "edit but not delete" can't be given |
| Global Admin | `files.manage` manages every **shared** folder. My Files are closed to everyone, and the page says so to staff |
| Bin | Delete only sets `deleted_at`. There is no bin page, no restore, and no purge job although the schema comment names one |
| External links | None. Files are served only to signed-in users by `GET /api/v1/files/entries/{id}` |
| Names in the audit | Uploading to Files writes the file's original name into the audit, because the Files upload policies don't set `privateName`. ADR-070 says names are left out |
| Tabs | Window/Help tabs come from `app-frame` (ADR-100, all windows); My/Shared are `RouteTabs` |

## 2. Scope

**In:** the tree and page layout; a separate delete right; the bin; external links.
**Out:** rights on subfolders (a folder that needs its own rights becomes a top folder), uploads by outsiders, zipping a folder, editing documents online, removing the Help tab from other windows.

## 3. Design

### 3.1 Layout
- Left column: My Files, Shared Files with its top folders (only those the person may open), then Recent, My Links, Bin. Nodes open one level at a time; children load on demand.
- Main column: one breadcrumb row with Help (`?`), New and Upload; search and filters; the list. Phone: the tree becomes a drawer.
- Help in Files becomes the `?` button, opening the same `?help=1` article. Other windows keep their tab.
- Search covers names in places the person may read. Files selects the readable file ids in SQL; a new `documents` query filters those ids by name and pages the result (no cross-schema join).
- Routes stay `/files/my` and `/files/shared?folder=`; old links keep working.

### 3.2 Rights
| Level (UI) | Stored | May |
|---|---|---|
| Read | `read` | list, open, download |
| Edit | `write` | also upload, make subfolders, rename |
| Delete | `delete` | also move files and subfolders to the bin |
| Manage | `manage` | also rename or delete the top folder, give rights, make links |

- **Migration:** existing `write` grants become `delete`, so nobody loses anything on the day; managers may lower them. It takes two releases, because the running version and a rollback must understand the data: first the code learns `delete` and the check is widened while `write` still deletes, then the grants are converted, `write` stops deleting and the dialog offers the new level.
- Rights stay additive ranks in the pure `engine/access.ts`; every service that bins asks for `delete`.
- The creator gets `manage`, as today. A top folder keeps one manager, as today.

### 3.3 Global Admin
Sees and manages all shared folders, all links to shared files and the shared bin. This comes from `files.manage`, which the Administrator role holds too. **My Files: the Global Admin sees them too (Max, 2026-12-27).** A new permission `files.private.read_all`, given to the Global Admin role only, lists and downloads any person's My Files; it can't change them and never sees what the owner deleted, in the bin or outside it. Each download is audited (who, whose, entry id). The page, the help and a CRM update announce it one release before it opens.

### 3.4 Bin
- Bin page: what the person deleted or may restore (their own My Files; shared folders where they hold `delete`; all shared for `files.manage`).
- Restore of a folder brings back only what was deleted with it (same `deleted_at`). A top folder needs `manage`.
- If the parent is gone, the item goes to the nearest living parent under the same top folder or owner, else the person picks a folder. A name clash gets a suffix. A file that was added again meanwhile answers a conflict.
- **Purge** after 30 days, nightly in the worker: one transaction removes the `files` rows and queues the removal of the bytes through the outbox; a new `documents` service deletes the object with retries. A file that still has a live entry is skipped. A dry-run setting only counts; it is turned off before acceptance.

### 3.5 External links
- **Who:** the owner of a private file; `manage` on the shared folder; plus a new permission `files.link.create` (default: built-in roles that hold `files.shared`; field roles don't get it), so the Global Admin can switch it off per role. Custom roles are given it by hand.
- **What:** one file, or one folder (its files and subfolders, live). Download only.
- **Form:** For Whom (required), password (generated, may be changed, at least 10 characters), expiry (7 days by default, 90 at most). Password and expiry can't be left out.
- **Address:** `/s/<token>`, 256 random bits; the database keeps only a SHA-256 of it. The full link is shown once and never stored for idempotent replay; later the person makes a new one. The password is stored with a salted scrypt hash.
- **Opening:** public page in ro/ru/en (added to the proxy's public pages, so nobody is sent to the staff login), no file or folder name before the password. A correct password sets a signed, HttpOnly, SameSite=Strict cookie for that link only, 30 minutes. The password form returns to our page; each download is a GET that checks the link again and redirects to a storage URL valid 5 minutes (`fileDownloadUrl` gets an expiry option; it is fixed at 10 minutes now).
- **Guessing:** 5 wrong passwords in a fixed 15-minute window for one link from one address, counted in Postgres; a refused attempt runs no hashing. 20 wrong in total, counted atomically, close the link and notify its author. Unknown, expired and closed links give the same answer.
- **A link stops** when it expires, is closed, its file or folder is binned, or its author is deactivated or loses the right. Checked on every request, not by a job.
- **Headers:** `noindex`, `no-store`, `Referrer-Policy: no-referrer`; our app never logs or audits the token or password. Checked in step 4: Railway's HTTP log records the request path, so it holds the address, for members of the Railway project only.
- **Record:** made, closed, opened, downloaded (time and file id, no visitor IP). The author sees the count and last download under My Links; the first download sends a bell notice.
- **Malware scan:** ClamAV is off on the current server by Max's choice, so files there are `skipped`, not `clean`. Links work with `skipped` files there; in production they require `clean`, through a setting and a new `requireClean` option of `fileDownloadUrl`.

## 4. Data
- `files.folder_access.level` allows `delete`. `lift_app` may update `parent_id` on `files.folder` and `folder_id` on `files.entry` (for restore).
- New `files.link`: id, token_hash (unique), password_hash, target (entry or folder, exactly one, plain ids without a foreign key; a missing target means the link is stopped), recipient, created_by, created_at, expires_at, closed_at, failed_attempts.
- New `files.link_event`: link_id, kind, entry_id, at; a nightly job deletes events older than 12 months.
- New `files.link_attempt`: link_id, hashed address, window start, count; deleted with the same job after a day.

## 5. Steps (one PR each; tests first)
1. **Rights, in two releases:** 1a the code understands `delete`, `privateName` on both Files policies; 1b converts the grants and offers the level. My Files opens to the Global Admin with step 2 instead (changed 2026-12-27): staff get time to read the notice, and the owner picker is built once, in the tree. 1a also carries the notice to staff. Unit matrix of level by action; integration test that old `write` keeps deleting after the migration and a new `write` can't.
2. **Layout:** the Global Admin's access to My Files (3.3), tree, breadcrumb row, `?`, search, list/grid. Component tests for loading, empty and error; e2e ro; phone.
3. **Bin:** page, restore, purge job. Integration tests on the 30-day edge, a missing parent, a name clash.
4. **Links:** service, public page, My Links. The link service checks the author's current rights itself. E2e: a signed-out visitor in ro, ru and en. Tests in section 6; `security-reviewer` before merge.
5. **Gates:** verification loop, audit in `docs/audits/`, docs.

Each step updates its help article (ro, ru, en) and screenshots, and adds a CRM update file. Owning docs: DATABASE, API, SECURITY, FRONTEND-ARCHITECTURE, DECISIONS, ROADMAP, PROGRESS.

## 6. Acceptance criteria
- [x] One row above the list in Files; no tab rows. Existing `/files/...` links open the same folder. *(e2e `files.spec.ts` (no tabs, tree and search open the same folders))*
- [x] Each of the four levels can do exactly what the table in 3.2 says (test matrix), and a person without a right gets 404. *(integration `files.test.ts` (edit and delete rights, rights in every folder inside, migration 0120))*
- [x] Only the Global Admin opens another person's My Files, can't change them, doesn't see deleted items there, and each download leaves an audit row; an Administrator gets 404. *(integration `files.test.ts` (My Files of others, audited downloads))*
- [x] A binned item comes back within 30 days and is gone, object included, after 30, also when the first storage delete fails. Purging a linked file works. *(integration `files-bin.test.ts` (30 days to the minute, storage failing first))*
- [x] Wrong password, expired, closed, binned target, deactivated author, author without the right: no download and no name shown (one integration test each). *(integration `files-links.test.ts`, one test each)*
- [x] After 5 wrong passwords from one address in 15 minutes a correct one from it is refused, and works after the window; also with parallel attempts. *(integration `files-links.test.ts`, parallel tries included)*
- [x] With `requireClean` on, an unscanned file is refused. *(integration `files-links.test.ts`)*
- [x] Search is right for a person with more than 500 readable files. *(integration `files.test.ts` (more than 500 files))*
- [x] No token, password or file name in app logs, new audit rows or stored idempotent answers (test on captured output). *(`links-routes.test.ts` on captured logs; integration `files-links.test.ts` (database, audit, outbox), `files.test.ts` (upload audit); links keep no idempotent answers)*
- [x] Coverage of `engine/` and the link service at least 90 %. *(`engine/` 100 %, link service files 93 to 100 % of lines, 2026-12-27)*

## 7. Risks
- **A link leaves the company by mistake.** Password and expiry are required, the author sees every link and closes it in one click, the Global Admin sees all.
- **A live folder link shows files added later.** The dialog says so; a file link is the default.
- **A changed meaning of Edit.** Covered by the migration.

## 8. Ideas offered to Max (not in scope until he picks)
1. Upload by link: an outside organisation sends files into a folder without a login.
2. File versions: a new file with the same name keeps the old one.
3. Move files and whole folders by dragging, including from the computer.
4. View PDF, photos and Office files without downloading.
5. Folders created for each client and elevator, linked with their pages.
6. A folder template for a new installation project.

## 9. Open questions
1. Answered by Max 2026-12-27: the Global Admin also sees personal My Files (3.3).
2. Who may make external links? Default: folder managers, and owners for their own files, in office roles.
