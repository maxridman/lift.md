# Mobile app for field staff (post-M8 candidate)

Status: **confirmed by Max 2026-12-13 (option B + A, "Telegram Mini App + web app icon"); recorded as ADR-066. Questions 2 to 5 run on their defaults. Built 2026-12-13 after M5 on branch `claude/mobile-app`; ADR-066 lists what differs from this plan.** Plan branch `claude/project-thread-kra46y`. ADR-066 (063 to 065 are taken by M5, Phase 5 hosting and the Gmail inbox plan).

## Why and for whom

Technicians and installers (10 to 30 people, Android and iPhone) use the platform on a phone: QR sticker scan, the elevator page, visit, stop and spare-part forms with photo and video uploads (M1 phase 11, M2 phase 4), and project tasks (M4). Today they open these pages in the phone browser. The PRD says "no native app: mobile access is the web platform opened in a webview or mobile browser", and Max decided "mobile = webview of the web app" (2026-12-11). On 2026-12-13 Max asked to also consider a **Telegram Mini App** ("Telegram WebApp"), since M5 puts the field teams on a lift.md Telegram bot.

Goal: one tap from the phone home screen (or from Telegram) to the field pages, a working in-app QR scan, no repeated logins, and nudges when something needs the technician, without a second codebase.

## Gate check before planning (quality-gates.md, "before starting")

1. **ECC:** the agents this work needs are present in the session: `ecc:planner`, `ecc:architect`, `ecc:tdd-guide`, `ecc:typescript-reviewer`, `ecc:security-reviewer`, `ecc:database-reviewer`, `ecc:e2e-runner`, and the `ecc:search-first`, `ecc:tdd-workflow` and `ecc:verification-loop` skills. Nothing is missing.
2. **PRD and architecture reviewed:** the PRD non-goal "native mobile app"; ARCHITECTURE section 1 ("mobile is responsive web/PWA opened in a webview"); ADR-018 (QR, uploads, 30-day technician sessions); ADR-022 (direct uploads); ADR-036 (2FA roles); SECURITY section 1 (sessions); the M5 plan (`telegram.user_link`, bot reminders, F4 QR links).
3. **Search first** (sources at the end). npm checked 2026-12-13: `@tma.js/sdk` 3.3.0, `@telegram-apps/sdk-react` 3.3.9, `web-push` 4.0.0, `@serwist/next` 9.6.0, `@capacitor/core` 9.2.0, `@capacitor-mlkit/barcode-scanning` 8.2.2, `jsqr` 1.4.0. **The recommended option adds no npm dependency**: Telegram's own `telegram-web-app.js` is loaded on one route, and the launch-data check uses `node:crypto`.
4. **Acceptance criteria:** listed below and copied into ROADMAP ("Mobile app for field staff").

## What exists today

- Phone pages `/[locale]/m/elevators/[id]` and `/[locale]/m/scan/[state]`, `FieldLayout`, `/e/{token}` sticker links (rate-limited, scan log), `FileUploader` with `capture="environment"` and presigned direct uploads up to 200 MB.
- Technician and installer sessions last 30 days (sliding).
- No web app manifest, no service worker, no offline queue (API.md mentions a "mobile offline retry queue" for `/log-entries`; it isn't built), no push.
- `X-Frame-Options: DENY` and `frame-ancestors 'none'` on every page.
- M5 (in progress, PR #54) adds `telegram.user_link` (one Telegram account per user), bot replies, F8 reminders for open stops, `/mylifts`, and lift assignments.

## Options compared

| | A. Installable web app (PWA) | B. Telegram Mini App | C. Native store apps (Capacitor 9) | D. Play Store listing of the PWA (TWA) |
|---|---|---|---|---|
| What it is | Home-screen icon that opens crm.lift.md full screen | The same pages opened inside Telegram from the bot's menu button or a link | Our web pages inside an iOS and an Android app shell from the stores | A Play Store wrapper around A |
| Second codebase | No | No (one entry page) | Yes: two native projects, signing, releases | Small Android project |
| QR scan | System camera opens the sticker link. Android opens the installed app; on iPhone it opens Safari, which has its own login (iPhone home-screen apps keep separate cookies). In-app scanning: Android Chrome has `BarcodeDetector`; iPhone needs a decoding library | Telegram's native scanner (`showScanQrPopup`, Bot API 6.4+) on Android and iPhone, no library | Native ML Kit scanner (plugin, new dependency) | As A, Android only |
| Login | Password once, 30-day session | Automatic from Telegram's signed launch data for users linked in M5; no password typing | Password once | As A |
| Notifications | Web push: Android yes; iPhone only for home-screen apps on iOS 16.4+. Needs `web-push` (new dependency), VAPID keys, a subscription table | The bot already messages the technician (M5 reminders and confirmations); nothing new | Native push needs Firebase/APNs (a provider SDK, against "portable infrastructure") | As A |
| Photo and video upload | Works now | Standard file picker inside Telegram's webview; must be checked on real Android and iPhone clients. Fallback: send the media to the bot (M5) | Works | Works |
| Offline | Possible later (service worker plus an IndexedDB queue) | Not realistically | Possible later | As A |
| Costs | $0 | $0 | Apple Developer $99 a year; Google Play $25 once; a Mac or paid macOS CI for iPhone builds | Google Play $25 once |
| Store and approval risk | None | None (no review for Mini Apps) | Apple may reject a website wrapper (guideline 4.2, minimum functionality); a new personal Play account must run a 12-tester, 14-day closed test; an organisation account needs a D-U-N-S number | 12-tester rule or D-U-N-S, as C |
| Updates | Instant on deploy | Instant on deploy | Web part instant; shell needs store releases and review | Instant (shell rarely) |
| Office staff | Works | Not meant for them (they use the browser) | Works | Android only |

Notes:
- Moldova is outside the EU, so Apple's 2024 EU change to home-screen web apps never applied here.
- Google's Android developer verification for sideloaded apps started 2026-09-30 in four countries and expands during 2027. A and B install no APK, so they are unaffected.
- A Mini App opened from Telegram Web in a desktop browser runs in an iframe and would need third-party cookies and a `frame-ancestors` exception. This plan supports the mobile and desktop Telegram apps only and keeps `frame-ancestors 'none'`.

## Recommendation: B + A ("Telegram Mini App plus installable web app")

After M5 the field staff live in Telegram. The Mini App gives them a native QR scanner and password-free login on both platforms, and the bot is already the notification channel. The installable web app covers anyone who prefers a home-screen icon, costs one manifest, and keeps the door open to offline later. Native store apps (C) cost money and Apple review risk and add a Firebase dependency, with no feature the field team needs today. Revisit C only if a real need appears (NFC, background location, full offline).

## Scope (if B + A is chosen)

In:
- **Field home** `/[locale]/m`: "Scan sticker", "Enter lift code", my assigned lifts (M5 assignments), my open stops and project tasks. It is the start page for both A and B.
- **A:** `app/manifest.ts` (name "lift.md", `display: standalone`, `start_url` `/ro/m`, theme colour from tokens), 192, 512 and maskable icons plus `apple-touch-icon` generated from the central brand logo, safe-area padding, an in-app back button in standalone mode, a one-time "Add to home screen" hint on field pages (iPhone instructions, Android `beforeinstallprompt`). No service worker in this plan.
- **In-app scan in A:** `BarcodeDetector` where the browser has it (Android Chrome); elsewhere "Enter lift code" plus the system camera. No decoding library (question 2).
- **B:** route `/[locale]/tg` that loads Telegram's official `telegram-web-app.js` (CSP widened for this route only), posts the signed `initData` to `POST /api/v1/auth/telegram`, and lands on the field home or on the lift named by `startapp`. Telegram BackButton and header colour wired to `FieldLayout`; "Scan sticker" uses `showScanQrPopup` and accepts only our own `/e/{token}` links or lift codes.
- **Telegram login (security-sensitive):** the server checks the `initData` HMAC-SHA256 (key derived from the bot token with `WebAppData`), rejects data older than 5 minutes and replays (hash stored once), resolves the Telegram user through `telegram.user_link` to an active user, and opens a normal database session marked `origin = telegram` with a 24-hour lifetime (re-issued silently on each open). Users with a 2FA role (Global Admin, admin, accounting, management) are refused here and sent to the browser (question 3). Every sign-in and refusal is audited; rate class `anonymous`.
- **Bot entry points:** private-chat menu button "Open lift.md"; links `t.me/<bot>/<app>?startapp=lift_<code>` in bot replies, which also work in groups (keyboard `web_app` buttons are private-chat only).
- **Max's one-time setup:** create the Mini App in BotFather (`/newapp`, URL `https://crm.lift.md/tg` with no locale, short name `app`). Done by Max 2026-12-13 for `@liftmd_service_bot`; `/tg` picks the user's locale. No new secret: it uses `TELEGRAM_BOT_TOKEN`, already on the app service.

Out: web push (question 4), service worker and offline queue (question 5), native store apps, Telegram Web in a desktop browser, tuning office pages for the Mini App, Telegram payments.

## Phases

| # | Phase | Main files | Docs |
|---|---|---|---|
| 0 | Start gates: confirm M5 phase 3 (linking) is merged, record ADR-066, criteria in ROADMAP | DECISIONS, ROADMAP | DECISIONS, ROADMAP |
| 1 | Field home `/m` (tests first): assigned lifts, open stops, tasks, scan and lift-code entry; loading, empty, error states; ro/ru/en | `src/app/[locale]/m/page.tsx`, servicing and projects queries through their `index.ts` | FRONTEND-ARCHITECTURE (routes), UI-COMPONENTS if a component is added |
| 2 | Installable web app: manifest, icons from `src/ui/brand`, standalone tweaks, install hint, `BarcodeDetector` scan | `src/app/manifest.ts`, `public/icons/*`, `FieldLayout` | FRONTEND-ARCHITECTURE, DESIGN-SYSTEM (icons) |
| 3 | Telegram login: pure `identity/engine/telegram-init-data.ts` (HMAC, freshness, parsing) with property tests; `POST /api/v1/auth/telegram`; replay table; session source and lifetime; audit | `identity` module, one migration | API, SECURITY (sessions, login paths), DATABASE |
| 4 | Mini App shell: `/tg` entry, CSP for that route, BackButton, `showScanQrPopup`, `startapp` routing, menu button and `startapp` links from the M5 bot | `src/app/[locale]/tg/*`, `proxy.ts`, `telegram-intake` replies | FRONTEND-ARCHITECTURE, SECURITY (CSP), ARCHITECTURE (integration) |
| 5 | Device checks on real phones (Android and iPhone, Telegram and installed app): scan, a photo and a 100 MB video upload, stop form; screenshots to project files | `tests/e2e` | TESTING |
| 6 | Final gates: `verification-loop`, `typescript-reviewer`, `security-reviewer` (new login path), `database-reviewer` (migration), all checks green, PROGRESS, ECC compliance audit in `docs/audits/` | | PROGRESS, audits |

## Acceptance criteria (also in ROADMAP)

1. Lighthouse "installable" passes for `https://crm.lift.md/ro/m` on Android Chrome; the installed app opens full screen on the field home (manual check with screenshots, Android and iPhone).
2. Unit and property tests for `telegram-init-data`: a valid sample passes; a changed field, a wrong bot token, data older than 5 minutes or a reused hash is refused (`telegram-init-data.test.ts`, 100% branch coverage of the engine file).
3. Integration test: a linked technician gets a session with `origin = telegram` and a 24-hour expiry; an unlinked Telegram user, a deactivated user and a user with a 2FA role get `403` and no session; each case writes an audit row (`auth-telegram.test.ts`).
4. Inside Telegram on Android and iPhone, the bot's menu button signs a linked technician in with no password and shows the field home in under 3 seconds on 4G (manual, timed, recorded in PROGRESS).
5. Scanning a sticker with the Telegram scanner opens that lift's page and writes one scan-log row; a foreign QR code shows "not a lift.md sticker" and navigates nowhere (manual, plus e2e with the scanner stubbed).
6. A `startapp=lift_<code>` link from a group message opens that lift's page (e2e with a signed test `initData`).
7. A photo and a 100 MB video uploaded from the Mini App on Android and on iPhone reach `verified` (manual, recorded).
8. `/tg` is the only route whose CSP allows `telegram.org`; every route keeps `frame-ancestors 'none'` (unit test on the CSP builder).
9. No new npm dependency (`package.json` diff); every check in `.claude/rules/quality-gates.md` passes; axe reports no violations on `/m` and `/tg` in light and dark on a phone viewport.

## Questions for Max (defaults used if unanswered)

1. **Which way (the main decision):** B + A (recommended), A only, or C native store apps.
2. **In-app scanning on iPhone outside Telegram:** default no decoding library (lift-code entry and the system camera). Adding `jsqr` (Apache-2.0) would give the installed app its own scanner on iPhone too.
3. **Who may sign in through Telegram:** default every linked user except the 2FA roles. Alternative: technicians and installers only.
4. **Web push for the installed app:** default not now; the bot covers field notifications. Adding it needs `web-push`, VAPID keys and a subscription table.
5. **Offline:** default online only, with forms that keep their content and offer "Retry" when the network drops. If basements without signal are common, an offline queue can follow.

## Risks

- **File inputs inside Telegram's webview** have had client-specific bugs. Phase 5 tests them on real phones before anything is promised; the bot's media intake (M5) is the fallback.
- **Depends on M5 linking.** Phase 3 can't merge before M5 phase 3.
- **A new login path** widens the attack surface. Mitigations: HMAC check, 5-minute freshness, replay table, 2FA roles refused, 24-hour sessions, audit, `security-reviewer` before merge.
- **iPhone cookie split** (Safari vs home-screen app) means a technician may log in twice with option A. Accepted; option B avoids it.

## Sources

- Telegram Mini Apps: https://core.telegram.org/bots/webapps (scanner 6.4+, fullscreen and home-screen shortcut 8.0+, DeviceStorage and SecureStorage 9.0; latest Bot API 10.1, June 2026)
- Next.js PWA guide: https://nextjs.org/docs/app/guides/progressive-web-apps (manifest; web push on iOS 16.4+ home-screen apps only; Serwist for offline)
- Capacitor support policy: https://capacitorjs.com/docs/v8/main/reference/support-policy
- Google Play testing requirement for new personal accounts: https://support.google.com/googleplay/android-developer/answer/14151465
- Android developer verification: https://cybernews.com/tech/google-android-developer-verification-backlash/
- Apple guideline 4.2 and webview apps: https://developer.apple.com/forums/thread/829592
