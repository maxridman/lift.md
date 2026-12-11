"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ReactNode } from "react";

/** Light, dark or system; class strategy on <html> with no flash (DESIGN-SYSTEM 3). */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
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
