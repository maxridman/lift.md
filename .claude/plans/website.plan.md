# Public company website (lift.md) plan

*Status: **proposed 2026-12-14, awaiting Max's confirmation.** Nothing is built until Max confirms. Proposed decision: ADR-074 (check main's DECISIONS.md for the next free number before writing it; parallel threads collide).*

Requested by Max on 2026-12-14: "a fresh modern company website lift.md", separate from the CRM at crm.lift.md.

## 1. What exists today

`https://lift.md` is a WordPress site (generator tag WordPress 7.1.3, custom theme `liftmd`), already behind Cloudflare (email obfuscation is on). Checked 2026-12-14:

- **Pages:** Home ("Totul despre lifturi"), Utilaj (equipment catalogue: 5 categories, about 15 product pages: KLEEMANN L520, T710, A310, Maison Lift, Compact, Dumbwaiter, MoghilevLiftMas, VIMEC Dolce Vita, V65, T09 Roby, KLEEMANN/SYNEY escalators and travelators), Lucrările noastre (11 projects: Parliament, Presidency, Chișinău Airport, National Business Center, hotels, developers; text only, no photos), Despre noi, Contacte. RO, RU, EN.
- **Facts on the site:** founded 1998; first machine-room-less OTIS lift in Moldova (2002, Dedeman hotel); exclusive KLEEMANN dealer since 2008; installation, adjustment, maintenance, repair and modernisation of lifts, escalators, travelators; about 25 people, installers with 11 to 35 years of experience; clients include the Government, Presidency, airport, National Bank, malls, Linella, MAIB. Office: str. Grenoble 128, of. 304, Chișinău, MD-2048; (+373 22) 57-38-48 / 57-38-68.
- **Missing:** servicing (the 600+ lifts and 200+ client firms are not mentioned), an emergency line, project photos, a contact or quote form, structured data, a clear call to action.

## 2. Goals and measurable acceptance criteria

The site wins new installation and servicing contracts and tells existing clients how to reach servicing fast.

1. Every page exists in RO (default, at `/`), RU (`/ru/`) and EN (`/en/`); `website:i18n-check` reports zero missing keys.
2. Lighthouse (mobile) on Home, Services, a project page and Contacts: Performance, Accessibility, Best Practices and SEO all at least 95; Home transfers under 500 KB on first load.
3. Zero axe violations on every page template (Playwright + axe in CI).
4. The inquiry form, filled on the site, appears in the CRM under Sales > Website Inquiries within one minute, and "Create Lead" turns it into an opportunity with source `website` (integration + e2e test).
5. Spam: a submission with the honeypot filled, sent faster than 3 s, or failing the Turnstile check never reaches the sales list (tests); per-IP limit 5 per 10 minutes returns `429 rate_limited`.
6. Every old WordPress URL (list captured before the switch) answers 301 to its new page; a redirect test walks the full list.
7. `sitemap.xml` with `hreflang` alternates, `robots.txt`, canonical URLs, Organization + LocalBusiness JSON-LD that validates in Google's Rich Results test.
8. CI builds and tests the website on every PR that touches it; the CRM jobs don't run for website-only changes.
9. Max signs off the design (homepage mockup) before the other pages, and the finished site at **https://new.lift.md** before lift.md moves (Max 2026-12-14: "it shall be new.lift.md for check and tests before final deployment").

## 3. Site structure

| Page | Content |
|---|---|
| **Home** | Hero with a real photo, one line on what we do, two buttons: "Request an Offer" and the servicing phone. Figures: since 1998, 600+ lifts serviced, 200+ client companies, KLEEMANN exclusive dealer. Services in four cards, selected projects, partner brand logos, contact strip. |
| **Services** (4 subpages) | New installation (design support, supply, installation, commissioning); Maintenance and repair (contracts, response times, emergency line, how the monthly service works); Modernisation (replacing old lifts, partial upgrades); Escalators, travelators and accessibility platforms. Each ends with the inquiry form. |
| **Equipment** | Catalogue by category, product pages carried over from the current site, refreshed. Brands page (KLEEMANN, VIMEC, MoghilevLiftMas, others Max confirms). |
| **Projects** | Portfolio grid with photos, filter by type (residential, commercial, public, hotels). Starts with the 11 current projects plus new ones Max supplies. |
| **For clients** | Servicing clients: how to report a stopped lift (phone, Telegram), what the QR sticker in the cabin is, what to expect on a visit. |
| **About** | History (1998, OTIS 2002, KLEEMANN 2008), team and training, licences and certificates, legal details. |
| **Careers** | Optional: open positions for technicians and installers. |
| **Contacts** | Form, phones, email, office address with a static map image and "Open in Google Maps" link (no Google embed, so no third-party cookies), working hours. |
| **Privacy policy** | Required by Law 195/2024 because the form collects personal data. |

## 4. Technology (proposed)

- **Astro 7** (7.5.1, MIT) static site generator: plain HTML output, zero JavaScript by default, built-in i18n routing, content collections for projects and products (Markdown files in Git), image optimisation, `@astrojs/sitemap`. Two new dependencies, `astro` and `@astrojs/sitemap`, scoped to the website package only. Alternatives weighed: a second route group inside the CRM's Next.js app (couples the public site's uptime, deploys and attack surface to the internal app); WordPress refresh (plugins, PHP host, security patching); Hugo (Go templates, nothing shared with the TypeScript stack).
- **Where the code lives:** same repo, new folder `website/` as a pnpm workspace package. Reuses the Grey & Blue tokens (copied from DESIGN-SYSTEM.md into the site's CSS, not imported from the CRM's `@/ui`, which is React and app-only), fonts (Space Grotesk headings, Inter body), CI, ECC rules and docs. Railway watch paths keep website changes from redeploying the CRM.
- **No CMS at first:** texts in translation files, projects and products as Markdown. A change is a PR (Claude or the developer). A staff-editable CMS can come later if Max wants it.
- **Hosting: chosen by Max on 2026-12-14 (decision card): Cloudflare.** The build is static files, so any host works: **Cloudflare Workers static assets** (static requests are free and unlimited, served from Cloudflare's edge that already fronts lift.md, deployed by a GitHub Actions job with a Cloudflare API token Max creates). No Worker code is used, so nothing ties the site to Cloudflare; a Dockerfile (Caddy serving the files) is kept so it can move to Railway or any VPS in minutes. The alternative weighed was a small Railway service next to the CRM (about $1 to $3 a month).
- **Analytics:** Cloudflare Web Analytics (free, cookie-less, so no cookie banner). Google Search Console for indexing.

## 5. Inquiry form to CRM (sales module)

- The form (name, company, phone, email, building address or town, what they need: new lift, servicing, modernisation, repair, other; message; consent tick) posts to **`POST https://crm.lift.md/api/v1/public/inquiries`**. CORS allows only `https://lift.md`, `https://www.lift.md` and, during testing, `https://new.lift.md`; Turnstile's allowed hostnames match.
- New table `sales.web_inquiry` (status `pending_check`, `new`, `converted`, `spam`, `dismissed`; language; page it came from; IP hash, not the raw IP), migration in the sales module. The endpoint is unauthenticated, so it acts as a fixed system actor that holds only the new permission `sales.inquiry.submit`; it validates with Zod, checks honeypot and fill time, rate-limits per IP, writes the row and an outbox event in one transaction, with an audit row.
- **Turnstile** (Cloudflare's free, invisible captcha) is verified by the **worker**, not inside the request, to keep the "no external calls inside a request" rule: the worker calls `siteverify` and moves the row to `new` (bell to holders of `sales.inquiry.read`, optional email to a sales address) or to `spam`.
- CRM page **Sales > Website Inquiries**: list, open, "Create Lead" (the existing `createLead` with source `website`, links the inquiry), "Mark Spam", "Dismiss". Permissions `sales.inquiry.read` and `sales.inquiry.manage` for Sales, Management, Global Admin.
- Personal data: kept 12 months unless converted (cleanup job), shown only to those permissions.

## 6. SEO and launch

- Per-page title and description in each language, `hreflang`, canonical URLs, Open Graph images, JSON-LD (Organization, LocalBusiness with address, phones, opening hours; Service per service page).
- Keyword focus on real Moldovan searches: "lifturi Chișinău", "montare lift", "deservire lift", "modernizare ascensor", "лифты Кишинёв", "обслуживание лифтов".
- 301 redirects from every old WordPress URL (`/equipment/...`, `/works/...`, `/about-us/`, `/ru/...`, `/en/...`) to the new pages, so search ranking carries over.
- Launch in two steps. **Test at new.lift.md:** every build of `main` deploys there (a Cloudflare custom domain, `noindex` header and `Disallow: /` so Google never indexes the copy); Max and staff check pages, languages, phones and the form end to end, with test inquiries landing in the dev CRM. **Final switch:** after Max's sign-off, the same build goes to `lift.md` and `www` in Cloudflare (Max does the DNS step), `noindex` removed; WordPress stays untouched for two weeks as a fallback, then Max cancels its hosting. Google Business Profile updated with the new link.

## 7. Questions for Max

1. ~~Hosting~~: answered 2026-12-14, Cloudflare.
2. **Texts and photos:** can you send project photos (finished installations, team at work, the office), the logo as SVG, certificates and licences? Until then I draft texts in RO/RU/EN from the current site and CRM facts, with placeholders clearly marked "photo needed". No stock photos of other companies' lifts, no invented testimonials.
3. **Figures and claims:** OK to publish "since 1998", "600+ lifts serviced", "200+ client companies", "exclusive KLEEMANN dealer", the client names from the current site, and an emergency number (which one, and is it 24/7)?
4. **Who gets inquiries:** which CRM role or people get the bell, and should an email also go to an address like sales@lift.md?
5. **Content editing:** is editing through Claude or the developer enough, or do staff need to change texts and add projects themselves?

## 8. Phases (each a PR into `main`)

1. **Design:** homepage mockup, desktop and phone, RO, for Max's sign-off (criterion 9).
2. **Skeleton:** `website/` package, Astro, tokens, layout (header, language switch, footer), i18n check, CI job with path filters, axe and Lighthouse budget tests.
3. **Pages:** all pages and content collections in RO/RU/EN, carried-over products and projects.
4. **Inquiries in the CRM:** table, endpoint, worker Turnstile check, Sales > Website Inquiries page, tests (unit, integration on real Postgres, e2e), docs (DATABASE, API, SECURITY, FRONTEND-ARCHITECTURE).
5. **SEO and redirects:** metadata, JSON-LD, sitemap, 301 map captured from the live WordPress site.
6. **Launch:** deploy to new.lift.md from phase 2 on (so Max can follow progress there), Max's review and tests there, then the final switch to lift.md (DNS steps for Max), Search Console and Business Profile.

Quality gates per [.claude/rules/quality-gates.md](../rules/quality-gates.md): code review, security review (the public endpoint is new unauthenticated surface), database review for the migration, verification-loop, docs and PROGRESS updated, ECC audit after launch.

## 9. Risks

- The public endpoint is the CRM's first unauthenticated write: mitigated by the system actor with one permission, Zod, size limits, rate limits, honeypot, Turnstile in the worker, and no data returned.
- Content is the long pole: the site can launch with drafted texts, but real photos make the difference. Ask early.
- SEO dip at the switch: mitigated by the full 301 map and keeping URLs stable where sensible.
