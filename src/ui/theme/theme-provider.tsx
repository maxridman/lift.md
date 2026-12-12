"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ReactNode } from "react";

/** Light, dark or system; class strategy on <html> with no flash (DESIGN-SYSTEM 3). */
export function ThemeProvider({ children, nonce }: { children: ReactNode; nonce?: string }) {
  return (
    <NextThemesProvider
      {...(nonce ? { nonce } : {})}
      attribute="class"
      defaultTheme="light"
      enableSystem
      storageKey="ui-theme"
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
