# Public company website (lift.md) plan

*Status: **phases 1-2 and the homepage built 2026-12-14, live at new.lift.md (test stage); leads into the CRM, AI chat, other pages and the switch of lift.md still to come.** Hosting (Cloudflare), test domain, logo and hero chosen by Max. Decision: [ADR-075](../../docs/DECISIONS.md#adr-075).*

Requested by Max on 2026-12-14: "a fresh modern company website lift.md", separate from the CRM at crm.lift.md. Max's direction the same day: "modern, dynamic, minimalistic and apple-inspired ... full of air, with some animations, snappy and easy to read"; "all leads shall land to CRM"; "small AI form where people can chat about what they need, AI will answer and ask questions to properly qualify lead in their language".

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
5. AI chat: in a scripted test conversation in each of RO, RU and EN, the assistant answers in the visitor's language, asks the qualifying questions (need, building and location, floors and lift count, timeline, contact) and, once the visitor agrees, creates one inquiry with those fields and the full transcript; it never quotes prices, never promises dates, and stays on topic (eval set of at least 30 scripted conversations, including off-topic and prompt-injection attempts, passes at least 90 percent, run in CI with a recorded fake and on demand against the real API).
6. Spam: a submission with the honeypot filled, sent faster than 3 s, or failing the Turnstile check never reaches the sales list (tests); per-IP limit 5 per 10 minutes returns `429 rate_limited`.
7. Every old WordPress URL (list captured before the switch) answers 301 to its new page; a redirect test walks the full list.
8. `sitemap.xml` with `hreflang` alternates, `robots.txt`, canonical URLs, Organization + LocalBusiness JSON-LD that validates in Google's Rich Results test.
9. CI builds and tests the website on every PR that touches it; the CRM jobs don't run for website-only changes.
10. Max signs off the design (homepage mockup) before the other pages, and the finished site at **https://new.lift.md** before lift.md moves (Max 2026-12-14: "it shall be new.lift.md for check and tests before final deployment").

## 3. Design direction (Max, 2026-12-14)

**Name:** most clients know the company as **Augustelift** (Max, 2026-12-14: "it shall be clearly listed that its augustelift company because most of the clients know us by this name"). The logo lockup reads "Augustelift" with "lift.md" as the web address; the name appears in the header, the hero line, page titles ("Augustelift: lifturi ... | lift.md"), the footer, the chat greeting and the Organization JSON-LD (`name` Augustelift, `alternateName` lift.md, legal name SRL "Augustelift"), so searches for "Augustelift" find the site.

Apple-inspired: white space first, very large tight headlines (Inter Display), short sentences, one idea per screen, Lift Blue only for actions, steel-black panels for contrast, big rounded tiles (bento grid), a glass navigation bar, a horizontal project carousel. Motion is quick and quiet: sections fade up as they scroll in, figures count up, the hero lift doors open once on load; everything respects "reduce motion", and the motion code is a few lines of CSS plus one small script (no animation library). Mockup v2: `/mnt/project-files/website-design/v2-*` (desktop, phone, scroll video).

## 4. Site structure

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

## 5. Technology (proposed)

- **Astro 7** (7.5.1, MIT) static site generator: plain HTML output, zero JavaScript by default, built-in i18n routing, content collections for projects and products (Markdown files in Git), image optimisation, `@astrojs/sitemap`. Two new dependencies, `astro` and `@astrojs/sitemap`, scoped to the website package only. Alternatives weighed: a second route group inside the CRM's Next.js app (couples the public site's uptime, deploys and attack surface to the internal app); WordPress refresh (plugins, PHP host, security patching); Hugo (Go templates, nothing shared with the TypeScript stack).
- **Where the code lives:** same repo, new folder `website/` as a pnpm workspace package. Reuses the Grey & Blue tokens (copied from DESIGN-SYSTEM.md into the site's CSS, not imported from the CRM's `@/ui`, which is React and app-only), fonts (Space Grotesk headings, Inter body), CI, ECC rules and docs. Railway watch paths keep website changes from redeploying the CRM.
- **No CMS at first:** texts in translation files, projects and products as Markdown. A change is a PR (Claude or the developer). A staff-editable CMS can come later if Max wants it.
- **Hosting: chosen by Max on 2026-12-14 (decision card): Cloudflare.** The build is static files, so any host works: **Cloudflare Workers static assets** (static requests are free and unlimited, served from Cloudflare's edge that already fronts lift.md, deployed by a GitHub Actions job with a Cloudflare API token Max creates). No Worker code is used, so nothing ties the site to Cloudflare; a Dockerfile (Caddy serving the files) is kept so it can move to Railway or any VPS in minutes. The alternative weighed was a small Railway service next to the CRM (about $1 to $3 a month).
- **Analytics:** Cloudflare Web Analytics (free, cookie-less, so no cookie banner). Google Search Console for indexing.

## 6. Leads into the CRM: AI chat and form (sales module)

- **Every lead lands in the CRM**: the AI chat, the short form (fallback for people who don't want to chat, and when the AI is unavailable) and click-to-call/Telegram links tagged by page. Both chat and form create a `sales.web_inquiry`; staff turn it into a lead with one click.
- **AI chat (the main entry point).** A chat panel on every page (floating button, and inline on Home and Contacts). It answers questions about our services in the visitor's language (RO, RU or EN, detected from what they write, switchable), and asks the qualifying questions a salesperson would: what they need (new lift, servicing, modernisation, repair), building type and address or town, floors and number of lifts, built or under construction, timeline, decision maker, contact (name, phone or email). When it has enough, it summarises and asks the visitor to confirm, then submits.
  - Runs in the CRM as a new public endpoint `POST https://crm.lift.md/api/v1/public/chat` (streamed reply), using the existing Claude adapter in `src/integrations/anthropic` (Node fetch, no SDK, no new dependency) and the same `ANTHROPIC_API_KEY`. Model: Claude Opus 5.5 (the project default) at low effort; Claude Haiku 5.5 is the cheaper option if Max prefers.
  - This is a synchronous external call inside a request, which CLAUDE.md forbids by default ("no external calls inside a request"), so it needs an explicit exception in the ADR, limited to this endpoint: a chat reply can't wait for the worker. Everything else (Turnstile check on the transcript, the bell, the email) still goes through the outbox.
  - The model gets one tool, `submit_inquiry` (strict JSON schema: need, building, location, floors, lift count, timeline, contact, language, summary); the server validates it with Zod and writes the inquiry and transcript in one transaction. The model has no access to CRM data, prices or other clients; the system prompt holds only public company facts and the services list. It never quotes prices or deadlines ("a specialist will prepare an offer").
  - Limits: Turnstile before the first message, at most 20 turns and 1,000 characters per message, per-IP and global daily caps, a monthly spend cap with an alert; when the cap or the API is down, the chat switches to the form.
  - Cost estimate: one qualification chat is about 10 short turns; with prompt caching, roughly USD 0.05 to 0.10 on Opus 5.5 (about USD 0.01 on Haiku 5.5). At 100 to 300 chats a month that is about USD 5 to 30 a month on Opus 5.5.
  - Privacy: the chat says it is an AI assistant and that the conversation goes to our sales team; the privacy policy names Anthropic as processor; transcripts follow the inquiry retention below.
- The form (name, company, phone, email, building address or town, what they need: new lift, servicing, modernisation, repair, other; message; consent tick) posts to **`POST https://crm.lift.md/api/v1/public/inquiries`**. CORS allows only `https://lift.md`, `https://www.lift.md` and, during testing, `https://new.lift.md`; Turnstile's allowed hostnames match.
- New table `sales.web_inquiry` (status `pending_check`, `new`, `converted`, `spam`, `dismissed`; language; page it came from; IP hash, not the raw IP), migration in the sales module. The endpoint is unauthenticated, so it acts as a fixed system actor that holds only the new permission `sales.inquiry.submit`; it validates with Zod, checks honeypot and fill time, rate-limits per IP, writes the row and an outbox event in one transaction, with an audit row.
- **Turnstile** (Cloudflare's free, invisible captcha) is verified by the **worker**, not inside the request, to keep the "no external calls inside a request" rule: the worker calls `siteverify` and moves the row to `new` (bell to holders of `sales.inquiry.read`, optional email to a sales address) or to `spam`.
- CRM page **Sales > Website Inquiries**: list, open, "Create Lead" (the existing `createLead` with source `website`, links the inquiry), "Mark Spam", "Dismiss". Permissions `sales.inquiry.read` and `sales.inquiry.manage` for Sales, Management, Global Admin.
- Personal data: kept 12 months unless converted (cleanup job), shown only to those permissions.

## 7. SEO and launch

- Per-page title and description in each language, `hreflang`, canonical URLs, Open Graph images, JSON-LD (Organization, LocalBusiness with address, phones, opening hours; Service per service page).
- Keyword focus on real Moldovan searches: "lifturi Chișinău", "montare lift", "deservire lift", "modernizare ascensor", "лифты Кишинёв", "обслуживание лифтов".
- 301 redirects from every old WordPress URL (`/equipment/...`, `/works/...`, `/about-us/`, `/ru/...`, `/en/...`) to the new pages, so search ranking carries over.
- Launch in two steps. **Test at new.lift.md:** every build of `main` deploys there (a Cloudflare custom domain, `noindex` header and `Disallow: /` so Google never indexes the copy); Max and staff check pages, languages, phones and the form end to end, with test inquiries landing in the dev CRM. **Final switch:** after Max's sign-off, the same build goes to `lift.md` and `www` in Cloudflare (Max does the DNS step), `noindex` removed; WordPress stays untouched for two weeks as a fallback, then Max cancels its hosting. Google Business Profile updated with the new link.

## 8. Questions for Max

1. ~~Hosting~~: answered 2026-12-14, Cloudflare.
2. **Texts and photos:** can you send project photos (finished installations, team at work, the office), the logo as SVG, certificates and licences? Until then I draft texts in RO/RU/EN from the current site and CRM facts, with placeholders clearly marked "photo needed". No stock photos of other companies' lifts, no invented testimonials.
3. **Figures and claims:** OK to publish "since 1998", "600+ lifts serviced", "200+ client companies", "exclusive KLEEMANN dealer", the client names from the current site, and an emergency number (which one, and is it 24/7)?
4. **Who gets leads:** which CRM role or people get the bell, and should an email also go to an address like sales@lift.md?
5. **AI chat:** OK to use Claude Opus 5.5 (about USD 5 to 30 a month at our volume) on the existing Anthropic account, and a monthly spend cap of USD 50? Haiku 5.5 is about ten times cheaper; I would run the eval set on both and show you the difference before launch.
6. **Content editing:** is editing through Claude or the developer enough, or do staff need to change texts and add projects themselves?

## 9. Phases (each a PR into `main`)

1. **Design:** homepage mockup, desktop and phone, RO, for Max's sign-off (criterion 10).
2. **Skeleton:** `website/` package, Astro, tokens, layout (header, language switch, footer), i18n check, CI job with path filters, axe and Lighthouse budget tests.
3. **Pages:** all pages and content collections in RO/RU/EN, carried-over products and projects.
4. **Leads in the CRM:** table, form endpoint, worker Turnstile check, Sales > Website Inquiries page (transcript view), tests (unit, integration on real Postgres, e2e), docs (DATABASE, API, SECURITY, FRONTEND-ARCHITECTURE).
5. **AI chat:** chat endpoint with streaming, `submit_inquiry` tool, limits and spend cap, chat panel on the site, eval set of scripted conversations in RO/RU/EN, security review (prompt injection, abuse, data exposure).
6. **SEO and redirects:** metadata, JSON-LD, sitemap, 301 map captured from the live WordPress site.
7. **Launch:** deploy to new.lift.md from phase 2 on (so Max can follow progress there), Max's review and tests there, then the final switch to lift.md (DNS steps for Max), Search Console and Business Profile.

**Status 2026-12-14:** Max asked to see the real page at new.lift.md before confirming the rest ("can u build the webpage itself on new.lift.md so i can check it?"). Phases 1 and 2 plus the homepage are built in `website/`: Astro 7.5.1 static site, RO at `/`, `/ru/`, `/en/`, the CRM's lift.md word mark with AugusteLIFT under it (Max), v3 design with real project photos, the AI chat as a labelled demo (not wired), noindex meta + `X-Robots-Tag` + robots `Disallow`. Checks: `astro build`, i18n key parity test, Prettier, axe (WCAG 2.2 AA, 0 violations on 3 languages at 1440 and 390 px). Hosting steps for Max: [website/README.md](../../website/README.md). Lighthouse budget in CI comes with the CI job (PR 99).

Quality gates per [.claude/rules/quality-gates.md](../rules/quality-gates.md): code review, security review (the public endpoint is new unauthenticated surface), database review for the migration, verification-loop, docs and PROGRESS updated, ECC audit after launch.

## 10. Risks

- The public endpoint is the CRM's first unauthenticated write: mitigated by the system actor with one permission, Zod, size limits, rate limits, honeypot, Turnstile in the worker, and no data returned.
- The AI chat says something wrong or off-brand: mitigated by a narrow system prompt with only public facts, no prices or promises, the eval set in CI, every transcript visible to sales, and a kill switch that falls back to the form.
- Abuse of the chat to run up API cost: Turnstile, per-IP and daily caps, monthly spend cap.
- Content is the long pole: the site can launch with drafted texts, but real photos make the difference. Ask early.
- SEO dip at the switch: mitigated by the full 301 map and keeping URLs stable where sensible.
