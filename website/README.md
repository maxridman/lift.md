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

- `public/video/hero-atrium.{webm,mp4}`: Mixkit clip 20827 "Elevator inside a building", 12.5 s seamless loop, no audio. **Mixkit Restricted Licence: personal use only.** Max chose it on 2026-12-14 for the demo at new.lift.md only, which must stay private (password-protected) while this clip is on it.
- Project photos: from the company's own lift.md site.
- Mixkit pages: trust the visible licence label ("Free License" or "Restricted License"), not the page's JSON-LD, which says `videoFree` for both.

## Launch blockers (before lift.md goes public)

1. **Replace or license the hero clip.** Buy the Envato Elements licence for Mixkit 20827 (register it for lift.md) or swap in a clip under a commercial licence (Mixkit "Free License", Pexels).
2. Remove the test-stage noindex (`PUBLIC_INDEXABLE=1`, `_headers`, `robots.txt`) and the password protection.
