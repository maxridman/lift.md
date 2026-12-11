import createMiddleware from "next-intl/middleware";

import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Locale handling for pages; API routes, Next internals and files are skipped.
  matcher: ["/((?!api/|_next|.*\\..*).*)"],
};
