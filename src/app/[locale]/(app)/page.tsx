import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { newId } from "@/platform/ids";
import { EmptyState, PageHeader } from "@/ui";

/**
 * Placeholder home until the operations dashboard (later M1 phases and M2).
 * Shows who is signed in; no business data.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("app");
  const ta = await getTranslations("auth");
  const tr = await getTranslations("roles");
  const actor = await currentActor(await headers(), newId());
  return (
    <>
      <PageHeader title={t("productName")} description={t("comingSoon")} />
      {actor && actor.kind === "user" ? (
        <EmptyState
          title={actor.name ?? ""}
          description={
            <span data-testid="signed-in-role" data-role={actor.role}>
              {ta("signedInAs", { role: tr(actor.role) })}
            </span>
          }
        />
      ) : null}
    </>
  );
}
