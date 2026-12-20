import "../globals.css";

import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { routing } from "@/i18n/routing";
import { currentBuildId } from "@/platform/build/build-id";
import { NewVersionNotice } from "@/ui";
import { brand } from "@/ui/brand";
import { ThemeProvider } from "@/ui/theme/theme-provider";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app" });
  return {
    title: { default: brand.tabName, template: `%s · ${brand.tabName}` },
    description: t("description"),
    robots: { index: false, follow: false },
    // Home-screen install (ADR-066): app/manifest.ts for Android, these for iPhone.
    // Setting `icons` replaces the app/icon.svg file convention, so the tab icon is listed too.
    icons: {
      icon: [
        { url: "/icon.svg", type: "image/svg+xml" },
        { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" },
      ],
      apple: "/icons/apple-touch-icon.png",
    },
    appleWebApp: { capable: true, title: brand.appName, statusBarStyle: "black" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Full screen on phones with a notch; the field layout pads the safe areas.
  viewportFit: "cover",
  themeColor: brand.chromeHex,
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  // The per-request CSP nonce from proxy.ts, for next-themes' inline script.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <NextIntlClientProvider>
          <ThemeProvider nonce={nonce}>
            {children}
            {/* After a deploy: offer a refresh, also in the Mini App, which has no reload. */}
            <NewVersionNotice build={currentBuildId()} />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
