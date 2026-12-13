import { setRequestLocale } from "next-intl/server";

import { BrandLogo } from "@/ui";

import { TelegramSignIn } from "./telegram-sign-in";

/** Telegram Mini App entry (ADR-066). BotFather points at /tg; next-intl adds the locale. */
export default async function TelegramEntryPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 p-page-x">
      <BrandLogo size="lg" className="text-center" />
      <div className="w-full max-w-sm">
        <TelegramSignIn />
      </div>
    </main>
  );
}
