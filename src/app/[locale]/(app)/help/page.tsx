import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import { HELP_SECTIONS, type HelpListItem, listHelpArticles, searchHelp } from "@/modules/help";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";
import { Button, Card, EmptyState, Input, PageHeader } from "@/ui";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

/** The help centre (ADR-100): search and every article the reader may see, by menu section. */
export default async function HelpCentrePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Search>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "help.read")) notFound();
  const t = await getTranslations("help");
  const raw = (await searchParams).q;
  const query = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, 200) ?? "";
  const items = query
    ? await searchHelp(actor, { query, locale })
    : await listHelpArticles(actor, { locale });

  return (
    <>
      <PageHeader title={t("centreTitle")} description={t("centreDescription")} />
      <form role="search" method="get" className="flex max-w-xl gap-2">
        <Input
          name="q"
          type="search"
          defaultValue={query}
          aria-label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          maxLength={200}
        />
        <Button type="submit" variant="secondary">
          {t("search")}
        </Button>
      </form>
      {items.length === 0 ? (
        <EmptyState
          title={query ? t("noResults") : t("noArticles")}
          description={query ? t("noResultsHint") : undefined}
        />
      ) : query ? (
        <Card title={t("results", { n: items.length })}>
          <ArticleLinks items={items} />
        </Card>
      ) : (
        HELP_SECTIONS.map((section) => {
          const inSection = items.filter((i) => i.section === section);
          if (inSection.length === 0) return null;
          return (
            <Card key={section} title={t(`sections.${section}`)}>
              <ArticleLinks items={inSection} />
            </Card>
          );
        })
      )}
    </>
  );
}

function ArticleLinks({ items }: { items: readonly HelpListItem[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id} className="flex flex-col gap-0.5">
          <Link
            href={`/help/${item.id}`}
            className="text-body font-medium text-primary underline-offset-2 hover:underline"
          >
            {item.title}
          </Link>
          <p className="text-secondary text-text-muted">{item.purpose}</p>
        </li>
      ))}
    </ul>
  );
}
