import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getHelpArticle } from "@/modules/help";
import { HelpArticle } from "@/modules/help/ui/help-article";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";
import { Breadcrumbs } from "@/ui";

export const dynamic = "force-dynamic";

/** One help article on its own page (ADR-100); 404 when the reader may not open its window. */
export default async function HelpArticlePage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "help.read")) notFound();
  const article = await getHelpArticle(actor, { id: id.slice(0, 100), locale });
  if (!article) notFound();
  const t = await getTranslations("help");
  return (
    <>
      <Breadcrumbs
        items={[{ label: t("centreTitle"), href: "/help" }, { label: article.text.title }]}
      />
      <HelpArticle article={article} headingLevel={1} />
    </>
  );
}
