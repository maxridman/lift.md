import { getTranslations, setRequestLocale } from "next-intl/server";

import { BrandLogo } from "@/ui/brand";

/**
 * Placeholder home until M1 adds login and the operations dashboard.
 * Shows no business data.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("app");
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-inline p-page-x text-center">
      <BrandLogo />
      <h1 className="text-page-title">{t("productName")}</h1>
      <p className="text-text-muted">{t("comingSoon")}</p>
    </main>
  );
}
