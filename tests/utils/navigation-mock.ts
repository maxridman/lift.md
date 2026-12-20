import { createElement, type ReactNode } from "react";
import { vi } from "vitest";

/** Shared mock for @/i18n/navigation in jsdom (no Next.js router there). */
export const routerMock = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  prefetch: vi.fn(),
  refresh: vi.fn(),
};
export const pathnameRef = { current: "/" };

export function navigationMockFactory() {
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: ReactNode }) =>
      createElement("a", { href, ...rest }, children),
    usePathname: () => pathnameRef.current,
    useRouter: () => routerMock,
    redirect: vi.fn(),
    getPathname: vi.fn(),
  };
}
