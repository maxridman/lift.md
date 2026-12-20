"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { Button, Card, DateText, PageHeader, useActionRunner } from "@/ui";

import { useVersionTitle } from "./news-list";
import type { ReleaseView } from "./views";

/** The changes of one CRM version, by left-menu section, with "How to use" and "Suggested by". */
export function ReleaseChanges({ release }: { release: ReleaseView }) {
  const t = useTranslations("news");
  const th = useTranslations("help.sections");
  return (
    <div className="flex flex-col gap-section" data-testid="release-changes">
      {release.sections.map((s) => (
        <section key={s.section} className="flex flex-col gap-2">
          <h2 className="text-card-title text-text">{th(s.section)}</h2>
          <ul className="flex list-disc flex-col gap-3 pl-5">
            {s.items.map((item) => (
              <li key={item.id} className="text-body text-text">
                <p>{item.text}</p>
                <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-secondary">
                  {item.help ? (
                    <Link href={`/help/${item.help.id}`} className="text-primary hover:underline">
                      {t("howToUse", { title: item.help.title })}
                    </Link>
                  ) : null}
                  {item.suggestedBy.map((s) => (
                    <Link
                      key={s.id}
                      href={`/suggestions/${s.id}`}
                      className="text-primary hover:underline"
                    >
                      {t("suggestedBy", { name: s.author, number: s.number })}
                    </Link>
                  ))}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A CRM version as a news page; "Got it" marks it read for the reader. */
export function ReleaseScreen({
  release,
  markRead,
}: {
  release: ReleaseView;
  markRead: (values: unknown) => Promise<ActionResult<{ marked: number }>>;
}) {
  const t = useTranslations("news");
  const version = useVersionTitle();
  const run = useActionRunner();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageHeader
        title={version(release.name)}
        description={<DateText value={release.date} format="date" />}
        breadcrumbs={[{ label: t("pageTitle"), href: "/news" }, { label: t("kinds.release") }]}
        actions={
          release.read ? null : (
            <Button
              iconLeft={<Check />}
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void run(() => markRead({ keys: [release.key] }), t("thanks"))
                  .catch(() => undefined)
                  .finally(() => setBusy(false));
              }}
            >
              {t("gotIt")}
            </Button>
          )
        }
      />
      <Card className="max-w-4xl">
        <ReleaseChanges release={release} />
      </Card>
    </>
  );
}
