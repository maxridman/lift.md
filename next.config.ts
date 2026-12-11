import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { pageExtensions } from "./src/platform/preview/preview";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  pageExtensions: pageExtensions(process.env),
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: false,
};

export default withNextIntl(nextConfig);
