import type { ReactNode } from "react";

import { BrandLogo } from "@/ui";

import { LanguageSwitch } from "./_components/language-switch";

/** Sign-in, forgot and reset pages: one centred card, no app shell. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 p-page-x">
      <BrandLogo size="lg" className="mb-2 text-center" />
      <div className="w-full max-w-sm">{children}</div>
      <LanguageSwitch />
    </main>
  );
}
