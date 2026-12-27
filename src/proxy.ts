import { type NextRequest, NextResponse } from "next/server";
import createMiddleware from "next-intl/middleware";

import { buildCsp, newNonce, safeNextPath } from "./platform/http";
import { mapOrigins, mapStyles } from "./platform/map";
import { locales, routing } from "./i18n/routing";

/**
 * Request proxy for pages (docs/SECURITY.md sections 3 and 7): locale
 * routing, a per-request nonce CSP, and the sign-in redirect. The redirect is
 * only for comfort: it checks that a session cookie exists, not that it is
 * valid. Every page and action still resolves the actor on the server.
 */
const intl = createMiddleware(routing);

/** Pages that work without a session (after the locale segment). */
const PUBLIC_PAGES = [
  "/login",
  "/forgot-password",
  "/reset-password",
  "/tg",
  // External links to files (ADR-111): their address and password are the key.
  "/s",
  "/ui-preview",
];
const SESSION_COOKIES = ["lift.session_token", "__Secure-lift.session_token"];

function isPublic(rest: string): boolean {
  return PUBLIC_PAGES.some((page) => rest === page || rest.startsWith(`${page}/`));
}

export default function proxy(request: NextRequest): NextResponse {
  const nonce = newNonce();
  const csp = buildCsp(nonce, {
    dev: process.env.NODE_ENV === "development",
    filesOrigin: process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT,
    mapOrigins: mapOrigins(mapStyles(process.env)),
  });
  const { pathname, search } = request.nextUrl;
  const [, first, ...restParts] = pathname.split("/");
  const locale = (locales as readonly string[]).includes(first ?? "") ? first : undefined;
  const rest = `/${restParts.join("/")}`.replace(/\/$/, "") || "/";

  let response: NextResponse;
  const signedIn = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (locale && !signedIn && !isPublic(rest)) {
    const login = new URL(`/${locale}/login`, request.url);
    login.searchParams.set("next", safeNextPath(pathname + search, `/${locale}`));
    response = NextResponse.redirect(login);
  } else {
    // next-intl forwards a copy of the request headers to the page, so set the nonce first:
    // the layout reads x-nonce, and Next reads the nonce for its own scripts from the CSP.
    request.headers.set("x-nonce", nonce);
    request.headers.set("content-security-policy", csp);
    response = intl(request);
  }
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Locale handling for pages; API routes, the QR entry /e/*, Next internals and files are skipped.
  matcher: ["/((?!api/|e/|_next|.*\\..*).*)"],
};
