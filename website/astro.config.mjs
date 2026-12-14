// Public company website (ADR-074). Static output, served by Cloudflare static assets.
// SITE_URL is the public origin; the test stage is new.lift.md (noindex).
import { defineConfig } from "astro/config";

const site = process.env.SITE_URL ?? "https://new.lift.md";

export default defineConfig({
  site,
  output: "static",
  trailingSlash: "always",
  build: { format: "directory" },
  i18n: {
    defaultLocale: "ro",
    locales: ["ro", "ru", "en"],
    routing: { prefixDefaultLocale: false },
  },
});
