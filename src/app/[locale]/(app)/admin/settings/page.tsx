import { ChevronRight } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";
import { Card, Icon, PageHeader } from "@/ui";

import { visibleSettings } from "../../_lib/settings-catalog";

export const dynamic = "force-dynamic";

/**
 * Administration > Settings (Max 2026-12-19, ADR-067 amended): one page that
 * links every settings page the user may open, grouped by department. Without
 * any of them the page does not exist. Each linked page checks its own
 * permission again.
 */
export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor) notFound();
  const groups = visibleSettings((permission) => can(actor, permission));
  if (groups.length === 0) notFound();
  const [tn, t] = await Promise.all([
    getTranslations({ locale, namespace: "nav" }),
    getTranslations({ locale, namespace: "settingsPage" }),
  ]);
  return (
    <>
      <PageHeader
        title={tn("groupSettings")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: tn("groupSettings") }]}
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => (
          <Card key={group.id} title={tn(group.labelKey)} padding="none" data-group={group.id}>
            <ul className="flex flex-col py-1">
              {group.links.map((link) => (
                <li key={link.id}>
                  <Link
                    href={link.href}
                    className="flex min-h-touch items-center gap-3 px-card py-2 text-body text-text hover:bg-surface-muted"
                  >
                    <Icon icon={link.icon} className="text-text-muted" />
                    <span className="flex-1">{tn(link.labelKey)}</span>
                    <Icon icon={ChevronRight} className="text-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
