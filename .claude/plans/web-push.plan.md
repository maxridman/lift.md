# Plan: push notifications on computers and phones (web push)

Status: confirmed by Max 2026-12-30 ("Да, оба канала": push and Telegram both deliver, `web-push` approved); built in one PR (#218), ADR-119 accepted. As built it differs in: no `pushsubscriptionchange` handler (each visit syncs), a test push once a minute per device, no `failed_count` or stored `permission` (looked up by template), an extra state `summarized`, a stranger's notice id opens the notice list instead of a 404.

**Ask (Max, 2026-12-30):** push notifications in the CRM, "сделай для десктопной и мобильной версии", with pictures of roughly how it will look. Mock-ups were sent the same day (project files, `push-notifications/`).

## What exists today (checked on `main` at e6b6543)

- Every bell notice emits one outbox event per recipient, `notifications.notice.created.v1` with `{ userId, template, data, notificationId }`; the subscriber `telegram.bell-notice` sends it to Telegram (ADR-097).
- `describeNotice` turns a template and its data into a title, body and link, on the page and in the worker.
- Profile has the Notifications card: 11 kinds x (CRM bell, Telegram), quiet hours (silent or hold) and a burst limit, stored in `notifications.preference` and `notifications.delivery_setting`.
- The web app manifest and icons exist (ADR-066). There is no service worker. ADR-066 chose "no web push" as a default; this plan replaces that line only.

## Scope

1. **Push is a third channel** beside the bell and Telegram, for every bell notice that also goes to Telegram (all but `platform.outbox.gave_up`, which is kept out so a failing queue can't alert about itself without end), on up to 10 of the person's devices: Chrome, Edge and Firefox on a computer, Safari on a Mac, Chrome on Android, and the Home Screen app on iPhone and iPad (iOS 16.4 or later).
2. **Turning it on.** The start page and the field home show one card, "Turn on notifications on this computer/phone?". The browser's own question appears only after a click on Turn On (Apple requires a tap). Not Now hides the card on that device for 30 days; Profile always offers it. Safari on iPhone shows the four Add to Home Screen steps instead. A browser where notifications are blocked shows how to unblock them. Inside the Telegram Mini App and in browsers without push, the card does not appear.
3. **Profile > Notifications** gets a Push column (on by default for every kind; it has effect once a device is on) and My Devices: name, date turned on, "This device", Turn Off, Send a Test.
4. **What a push says:** the bell's title and body, in the language that device used when it was turned on. A tap opens the notice's page and marks the notice read. An already open CRM tab is reused.
5. **Unread count on the app icon** where the system supports it (iPhone Home Screen app, installed app on Windows and Mac).
6. **Quiet hours and the burst limit** apply to push with the same saved settings; each channel counts its own messages. Silent mode sends `silent: true`; hold mode waits for the end of the quiet hours.
7. **Telegram is unchanged.** A person with both gets a notice in both and can switch either off per kind. *(Question 1.)*

**Not in scope:** offline mode or caching of pages, action buttons that change data from the notification, push to clients, app store apps, marketing messages.

## Limits to tell people

- On a computer the browser must be running, at least in the background; a push sent while it is closed arrives when it next starts, for up to 24 hours ([web.dev](https://web.dev/articles/push-notifications-faq)). Android wakes the browser itself.
- iPhone needs the app on the Home Screen ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- The text of a notice can be seen on a locked screen, as with Telegram. The phone's own settings hide it.

## Dependency (needs Max's approval)

**`web-push` 4.0.0** (MPL-2.0, 48 kB, 4 small dependencies: `jws`, `asn1.js`, `http_ece`, `https-proxy-agent`). It signs requests (VAPID) and encrypts messages (RFC 8291). Used unmodified in the worker only. Types: `@types/web-push` 3.6.4 is for the previous major version; check it at step 2, else a small local declaration.

| Option | Verdict |
|---|---|
| `web-push` | Chosen: the usual Node library, no account, no fee |
| Own code on `node:crypto` | Rejected: hand-written encryption to maintain for no gain |
| Firebase Cloud Messaging, OneSignal | Rejected: an outside account that sees every notice, and a provider lock-in |

Cost: $0. The browser makers' push services are free and need no account; they carry the message encrypted and can't read it.

## Design

- **Service worker** `public/sw.js`, plain JavaScript, handling only `push`, `notificationclick` and `pushsubscriptionchange`. No `fetch` handler, so it can't serve an old page after a deploy (see the new-version notice, PR #163). Served with `Cache-Control: no-cache` from `next.config.ts` `headers()` (the proxy skips paths with a dot). The CSP already has `worker-src 'self'`.
- **Message:** the declarative web push JSON (`web_push: 8030`, `notification: { title, body, navigate, silent, app_badge }`, [WebKit](https://webkit.org/blog/16535/meet-declarative-web-push/)), at most 3 kB. Safari 18.4+ shows it even if the worker script fails; other browsers get it through `sw.js`. Every push shows a notification: Safari withdraws permission from sites that send silent ones.
- **Opening:** `navigate` is `/{locale}/notifications/open/{notificationId}`, a route outside the `(app)` layout that checks the owner, marks the row read and redirects to the path from `describeNotice`; it is never linked with prefetch, because opening it changes data. No link comes from the message or the URL, so there is no open redirect. A notice with no bell row (the bell is off for that kind) links straight to its page. Signed out or with a session that ran out, it redirects to sign-in with `next` itself (the `(app)` layout drops `next` in the second case, `layout.tsx:34`), so the notice still opens afterwards.
- **Tables** (schema `notifications`, next free migration number):
  - `push_subscription (id, user_id, session_id, endpoint UNIQUE, p256dh, auth, locale, user_agent, created_at, last_seen_at, last_ok_at, failed_count)`; at most 10 per person, the oldest goes first. An endpoint that signs in as someone else moves to that person. Every visit rebinds the endpoint to the current session; no cascade from the session.
  - `push_notice (id = event id, user_id, category, permission, template, data, state, send_after, created_at)`, states `held`, `folded`, `sent`, `dropped`, like `telegram.notice`; deleted after 30 days. The text is rendered per device when it is sent, because devices can differ in language.
  - `preference.push boolean NOT NULL DEFAULT true`. `saveNoticeSettingsSchema` takes `push` as optional, so a tab opened before the deploy can still save.
  - The migration grants `DELETE` on both new tables to `lift_app` (not granted by default, as in `0099`).
- **Worker:** subscriber `notifications.push` on the existing event, once per event. It rebuilds the person's rights (`actorOnBehalfOf`), checks the template's permission and the kind's Push switch, applies quiet hours and the limit, then emits one `notifications.push.requested.v1` event per device in the same transaction (row ids only, like `queueMessage`), sent by a second subscriber `notifications.push-send`, so one dead device never delays or repeats another. 404 and 410 delete the device; 429 and 5xx retry with backoff. The existing one-minute sweep releases held notices and sends "N more".
- **Shared rules:** `telegram/engine/quiet.ts` (pure) moves to `notifications/engine/quiet.ts` with its tests, and Telegram imports it from `@/modules/notifications`. No copy.
- **Where the code lives:** the port and its fake in `notifications/ports.ts`, the `web-push` adapter in `src/integrations/`, wired in `src/composition/`. Both queues go in `worker/queues.ts`, both events in `subscriptions.ts`, the handlers and the sweep in `worker/main.ts`. `actorOnBehalfOf` is imported from `@/modules/identity`, as notifications already does for other functions.
- **Actions** (`identity.self.manage`, Zod): `savePushDevice`, `removePushDevice`, `sendTestPush` (5 per hour), and Push in `saveNoticeSettings`. Turning a device on or off writes an audit row without the endpoint or keys.
- **Configuration:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (an address of the CRM, no person's email). All three or none; without them the feature is hidden. The web app needs the public key, the worker all three. `pnpm push:keys` prints a new pair. Changing the keys means every device must be turned on again, so they are written once per environment.

## Security

- **Server-side requests:** the browser supplies the endpoint, so the server accepts only `https`, port 443, and the known push services: `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`. Checked on save and again on send; redirects are not followed.
- **Shared and lost devices:** a device's subscription is deleted, in the same transaction where there is one, on: Sign Out (a new `hooks.before` branch for Better Auth's `/sign-out`, which has no hook today), ending one session (`endUserSession`), "Sign out everywhere" (`forgetTrustedDevices`: all the person's devices, except the admin's own current one), a password reset (`onPasswordReset`) and deactivation. The browser also unsubscribes on Sign Out.
- **Idle sessions:** a session that simply runs out keeps its device, otherwise push would stop every night. Such a device is no longer in the user page's session list, so "Sign out everywhere" is the admin's way to remove it, and a device that has not opened the CRM for 60 days is removed by the sweep.
- The endpoint and its keys are secrets: never logged, returned to the page or written to the audit log.
- Rights are checked when the push is sent and again when the page opens.

## Steps (test-first)

**PR 1, server:** (1) move the quiet rules; (2) dependency, keys, environment, gateway with a fake for tests; (3) migration and device storage with the endpoint allowlist; (4) subscriber, per-device send, held and folded notices, removal of dead devices; (5) removal on sign-out, ended session, reset and deactivation.
**PR 2, screens:** (6) `sw.js` and the open page; (7) the turn-on card, iPhone steps, blocked state; (8) Profile column, My Devices, test push; (9) unread count on the icon; (10) Help article and CRM update entry in ro, ru, en with screenshots.
**Gate:** lint, format, typecheck, i18n, `sql:check`, unit, integration, build, e2e; TypeScript, database and security reviews; verification loop; audit `docs/audits/WEB-PUSH.md`. `package.json` lists the new auth e2e spec by name; new services are covered by `permission-coverage.test.ts`. The lines that contradict this plan (ADR-066 default, ARCHITECTURE on a service worker caching the app shell, the comment in `manifest.ts`) are corrected. Docs updated with the code: ARCHITECTURE, DATABASE, API, SECURITY, DEPLOYMENT, FRONTEND-ARCHITECTURE, UI-COMPONENTS, TESTING, DECISIONS, ROADMAP, PROGRESS.

## Acceptance criteria (go into docs/ROADMAP.md)

1. A notice queues exactly one push per device that is on; a repeated event queues nothing. *(integration)*
2. Nothing is sent to a deactivated person, one without the template's permission at send time, or for a kind switched off in Push. *(integration, RBAC cases)*
3. Quiet hours (silent and hold) and the limits 3, 5, 10 and none hold for push, and Telegram's results do not change. *(unit, integration with a fixed clock)*
4. A 404 or 410 removes the device; a 5xx retries only that device. *(integration on the fake gateway)*
5. Sign-out, an ended session, a password reset and deactivation leave no subscription; idle expiry keeps it, and signing in again and out removes it. *(integration, e2e for sign-out)*
6. An endpoint outside the allowlist, on another port or on a private address is refused. *(unit, security review)*
7. Opening a notice marks it read and lands on its page; someone else's notice id gives 404; with a session that ran out it opens after sign-in. *(integration, e2e)*
8. The card shows the right state for: can turn on, on, blocked, iPhone in Safari, not supported, Telegram Mini App. *(component)*
9. No axe violation on Profile and on the card; ro, ru and en complete. *(e2e, `i18n:check`)*
10. Standard gate green; reviews, verification loop and ECC audit recorded.
11. Live: Max gets a test push and a real task on his Windows computer and on a phone, with the CRM closed. *(Max)*

## Questions for Max

1. **Telegram and push together?** Default: both, and each person switches off what they don't need. Alternative: push replaces Telegram once a device is on; then a notice sent while the browser is closed can be missed.
2. **New dependency `web-push`:** approve?

## Risks

- **A real push can't be tested in CI** (it needs Google's or Apple's service). CI covers everything up to the fake gateway and the service worker's handlers; criterion 11 covers the rest.
- **Two notices for one event** for people with Telegram: the per-kind switches.
- **The browser drops a subscription by itself:** each visit compares the browser's subscription with the server's and saves it again if it changed.
- **People press Block:** the browser's question only follows our own card and a click.
