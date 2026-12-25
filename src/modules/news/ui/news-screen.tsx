"use client";

import { CheckCheck, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { Button, Card, PageHeader, Tabs, useActionRunner } from "@/ui";

import { NewsFormDrawer } from "./news-form";
import { NewsList } from "./news-list";
import type { NewsItemView, NewsSide } from "./views";

export interface NewsActions {
  save: (values: unknown) => Promise<ActionResult<{ id: string; status: string }>>;
  markRead: (values: unknown) => Promise<ActionResult<{ marked: number }>>;
}

/**
 * The News page (ADR-100 part B): every item, or one kind, newest first with
 * pinned Important on top; publishers also see the proposals waiting for
 * them, everyone their own drafts and proposals. "New News Item" opens the
 * form; "Mark all as read" clears the unread marks of what is shown.
 */
export function NewsScreen({
  side,
  sides,
  items,
  counts,
  canPublish,
  canPropose,
  actions,
}: {
  side: NewsSide;
  sides: readonly NewsSide[];
  items: NewsItemView[];
  counts: Partial<Record<NewsSide, number>>;
  canPublish: boolean;
  canPropose: boolean;
  actions: NewsActions;
}) {
  const t = useTranslations("news");
  const router = useRouter();
  const pathname = usePathname();
  const run = useActionRunner();
  const [form, setForm] = useState(false);
  const [marking, setMarking] = useState(false);
  const unread = items.filter((i) => i.unread).map((i) => i.key);

  const markAll = () => {
    setMarking(true);
    void run(() => actions.markRead({ keys: unread.slice(0, 100) }), t("allRead"))
      .catch(() => undefined)
      .finally(() => setMarking(false));
  };

  return (
    <>
      <PageHeader
        title={t("pageTitle")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap gap-2">
            {unread.length ? (
              <Button
                variant="secondary"
                iconLeft={<CheckCheck />}
                disabled={marking}
                onClick={markAll}
              >
                {t("markAllRead")}
              </Button>
            ) : null}
            {canPropose ? (
              <Button data-guide="news.new" iconLeft={<Plus />} onClick={() => setForm(true)}>
                {t("new")}
              </Button>
            ) : null}
          </div>
        }
      />
      <Tabs<NewsSide>
        guideId="news.tab"
        value={side}
        onValueChange={(v) => router.replace(v === "all" ? pathname : `${pathname}?side=${v}`)}
        items={sides.map((s) => ({
          value: s,
          label: t(`sides.${s}`),
          ...(counts[s] !== undefined ? { count: counts[s] } : {}),
          content:
            s === side ? (
              <Card>
                <NewsList items={items} />
              </Card>
            ) : null,
        }))}
      />
      {form ? (
        <NewsFormDrawer
          open
          onOpenChange={setForm}
          values={{
            id: null,
            version: null,
            kind: "event",
            title: {},
            body: {},
            imageFileIds: [],
            pinnedUntil: null,
          }}
          canPublish={canPublish}
          action={actions.save}
          onDone={(saved) => router.push(`/news/${saved.id}`)}
        />
      ) : null}
    </>
  );
}
