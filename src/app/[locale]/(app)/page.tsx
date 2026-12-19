import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";
import { EmptyState, PageHeader } from "@/ui";

import { ownRoleLabel } from "./_lib/role-labels";

/**
 * Home: field roles (technicians, installers) go to the phone field home
 * (Max 2026-12-19), management to the overview (M7); everyone else sees who
 * is signed in until their own dashboards come.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("app");
  const ta = await getTranslations("auth");
  const actor = await currentActor(await headers(), newId());
  if (actor?.kind === "user" && actor.field) redirect({ href: "/m", locale });
  // Management lands on the overview (M7, plan question 4 default).
  if (actor && can(actor, "reporting.overview.read")) redirect({ href: "/overview", locale });
  return (
    <>
      <PageHeader title={t("productName")} description={t("comingSoon")} />
      {actor && actor.kind === "user" ? (
        <EmptyState
          title={actor.name ?? ""}
          description={
            <span data-testid="signed-in-role" data-role={actor.role}>
              {ta("signedInAs", { role: await ownRoleLabel(actor, locale) })}
            </span>
          }
        />
      ) : null}
    </>
  );
}
