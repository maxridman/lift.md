# lift.md public website (Augustelift)

Static Astro site for the company (plan: [.claude/plans/website.plan.md](../.claude/plans/website.plan.md), [ADR-075](../docs/DECISIONS.md#adr-075)). It is separate from the CRM at crm.lift.md and has no server code: `astro build` writes plain files to `dist/`, so any static host or a small nginx container can serve it.

## Commands (from the repo root)

```sh
pnpm --filter lift-website dev          # http://localhost:4321
pnpm --filter lift-website build        # writes website/dist
pnpm --filter lift-website test         # i18n key parity
pnpm --filter lift-website format:check
```

## Layout

- `src/pages/`: RO at `/`, `ru/`, `en/`, plus `404`.
- `src/components/Home.astro`: the homepage for all languages; `Logo.astro`: the CRM word mark with AugusteLIFT under it.
- `src/i18n/{ro,ru,en}.json`: all texts (same keys, checked by `scripts/i18n.test.mjs`); `contact.mjs`: phones, address, IDNO.
- `src/assets/projects/`: project photos from the old site (resized; Astro makes WebP sizes at build).
- `public/_headers`, `public/robots.txt`: noindex while the site is the test stage at new.lift.md.

## Hosting: Cloudflare (Max's choice, 2026-12-14)

`.github/workflows/website-deploy.yml` builds the site and runs `wrangler deploy` on every push to `main` (and the website branch) that touches `website/`, or by hand (Actions > Website deploy > Run workflow). `wrangler.jsonc` serves `dist/` as static assets (no Worker code) on the custom domain `new.lift.md`; wrangler creates its DNS record and certificate in the lift.md zone.

One-time setup by Max (repo Settings > Secrets and variables > Actions):

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token from the "Edit Cloudflare Workers" template, limited to his account and the lift.md zone, plus Zone > DNS > Edit for lift.md.
- `CLOUDFLARE_ACCOUNT_ID`: the account ID (Cloudflare dashboard, account home, right column).

Without them the workflow skips with a warning. The final switch to lift.md (plan section 7) changes `SITE_URL` and the route, and removes the noindex lines; that needs Max's go-ahead.

## Media licences

- `public/video/hero-lift.{webm,mp4}`: Mixkit clip 4208 "Moving between floors", Mixkit Free License (commercial use, no credit needed; https://mixkit.co/license/). Trimmed to a 12.8 s seamless loop, no audio. Only clips marked "Free License" may be used: Mixkit's "Restricted License" is non-commercial.
- Project photos: from the company's own lift.md site.
