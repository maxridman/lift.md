# lift.md public website (Augustelift)

Static Astro site for the company (plan: [.claude/plans/website.plan.md](../.claude/plans/website.plan.md), proposed ADR-074). It is separate from the CRM at crm.lift.md and has no server code: `astro build` writes plain files to `dist/`, so any static host or a small nginx container can serve it.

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

One-time setup in the Cloudflare dashboard (the lift.md zone is already on Cloudflare):

1. **Workers & Pages > Create > Import a repository**, pick `maxridman/lift.md` (grant the Cloudflare GitHub app access to it).
2. Project name `lift-website`. Production branch: `main` (for a preview before merge, any branch works).
3. **Root directory:** `website`. **Build command:** `pnpm install --frozen-lockfile && pnpm build`. **Deploy command:** `npx wrangler deploy` (reads `wrangler.jsonc`: static assets from `dist/`, no Worker code).
4. Environment variable `SITE_URL=https://new.lift.md` (build time).
5. After the first deploy: **Settings > Domains & Routes > Add > Custom domain** `new.lift.md`. Cloudflare creates the DNS record and certificate itself.

Every push to `main` that touches `website/` then redeploys. The final switch to lift.md (plan section 7) changes `SITE_URL`, removes the noindex lines and moves the custom domain; that needs Max's go-ahead.
