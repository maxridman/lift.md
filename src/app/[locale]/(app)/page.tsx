import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { newId } from "@/platform/ids";
import { BrandLogo } from "@/ui";

import { SignOutButton } from "./sign-out-button";

/**
 * Placeholder home until the operations dashboard (M1 phase 7 and later).
 * Shows who is signed in; no business data.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("app");
  const ta = await getTranslations("auth");
  const actor = await currentActor(await headers(), newId());
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-inline p-page-x text-center">
      <BrandLogo />
      <h1 className="text-page-title">{t("productName")}</h1>
      <p className="text-text-muted">{t("comingSoon")}</p>
      {actor ? <p data-testid="signed-in-role">{ta("signedInAs", { role: actor.role })}</p> : null}
      <SignOutButton loginHref={`/${locale}/login`} />
    </main>
  );
}
