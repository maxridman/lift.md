"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, Card, DateText, EmptyState, FoldCard, Timeline, useToast } from "@/ui";

/** One audit row, ready for the browser: names resolved, no before/after values. */
export interface HistoryItem {
  id: string;
  at: string;
  /** A person's name, or null for the system (worker, CLI). */
  by: string | null;
  /** The person a worker acted for (an import commit), if any. */
  onBehalfOf: string | null;
  action: string;
  reason: string | null;
}

export interface HistoryPage {
  items: HistoryItem[];
  nextCursor: string | null;
}

export interface HistoryQuery {
  entityType: string;
  entityId: string;
  also?: { entityType: string; entityIds: string[] }[];
}

/**
 * An entity's audit history (docs/SECURITY.md section 6): newest first, 20
 * at a time. Shown only to `audit.read`; the page decides that. `folded`
 * starts it closed under its title (the user page, Max 2026-12-30).
 */
export function EntityHistory({
  initial,
  query,
  load,
  folded = false,
}: {
  initial: HistoryPage;
  query: HistoryQuery;
  load: (input: HistoryQuery & { cursor: string }) => Promise<ActionResult<HistoryPage>>;
  folded?: boolean;
}) {
  const t = useTranslations("audit");
  const tp = useTranslations("problems");
  const toast = useToast();
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);

  const more = async () => {
    if (!page.nextCursor) return;
    setBusy(true);
    try {
      const result = await load({ ...query, cursor: page.nextCursor });
      if (result.ok) {
        setPage((p) => ({
          items: [...p.items, ...result.data.items],
          nextCursor: result.data.nextCursor,
        }));
      } else {
        toast.add({ tone: "danger", title: tp("internal") });
      }
    } finally {
      setBusy(false);
    }
  };

  const label = (action: string) => {
    const key = `actions.${action.replaceAll(".", "_")}`;
    return t.has(key) ? t(key) : action;
  };
  const who = (item: HistoryItem) =>
    item.by ?? (item.onBehalfOf ? t("systemFor", { name: item.onBehalfOf }) : t("system"));

  const body = (
    <>
      {page.items.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <Timeline
          items={page.items.map((item) => ({
            id: item.id,
            at: <DateText value={item.at} format="datetime" />,
            actor: who(item),
            summary: item.reason ? (
              <>
                {label(item.action)}
                <span className="text-text-muted"> · {item.reason}</span>
              </>
            ) : (
              label(item.action)
            ),
          }))}
          footer={
            page.nextCursor ? (
              <Button variant="secondary" size="sm" onClick={more} loading={busy}>
                {t("more")}
              </Button>
            ) : null
          }
        />
      )}
    </>
  );

  return folded ? (
    <FoldCard title={t("title")} data-testid="entity-history">
      {body}
    </FoldCard>
  ) : (
    <Card title={t("title")} data-testid="entity-history">
      {body}
    </Card>
  );
}
