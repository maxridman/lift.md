import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { pageExtensions } from "./src/platform/preview/preview";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/**
 * Static security headers for every route, API included (docs/SECURITY.md section 7).
 * The nonce-based script CSP joins in proxy.ts with authentication in M1.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(self), payment=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The push service worker (ADR-119): browsers look for a new version on every check.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      // External links (ADR-111): the address is a secret, so it is never sent on or indexed.
      ...["/s/:path*", "/:locale/s/:path*", "/api/v1/public/links/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      })),
    ];
  },
  experimental: {
    // The register import accepts workbooks up to 10 MB (IMPORT_LIMITS); multipart adds a little.
    // Every other action stays small; the services cap their own inputs.
    serverActions: { bodySizeLimit: "11mb" },
    proxyClientMaxBodySize: "11mb",
  },
  // `next dev` would print every action's input: passwords, app passwords, tokens.
  logging: { serverFunctions: false },
  output: "standalone",
  pageExtensions: pageExtensions(process.env),
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: false,
};

export default withNextIntl(nextConfig);
