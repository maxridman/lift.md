"use client";

import { Check, Eye, RefreshCw, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, type Ref, useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import type { HomeLayout } from "@/platform/prefs";
import {
  Alert,
  ArrangeGrid,
  Button,
  Card,
  DateText,
  PageHeader,
  useActionRunner,
  useRefreshWhile,
} from "@/ui";

import {
  defaultLayout,
  HOME_BLOCKS,
  type HomeAudience,
  type HomeBlockId,
  moveBlock,
  type ResolvedLayout,
  resolveLayout,
  spanBlocks,
  toStoredLayout,
} from "../engine/home-layout";

/*
 * The start page (ADR-117): the same screen on Home and Overview. The page
 * builds the blocks the reader may see; their audience decides which show at
 * first, and Customize lets each person order, hide and bring back blocks for
 * themselves. Money and trends are "as of" the last refresh.
 */

/** Data older than this (a missed nightly run) gets a warning. */
export const STALE_AFTER_MS = 26 * 60 * 60 * 1000;

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface StartRefresh {
  asOf: string | null;
  lastFailedAt: string | null;
  /** Server time when the page was built (ISO), for the stale warning. */
  now: string;
  /** Asks the worker to recompute; absent without `reporting.refresh`. */
  request?: Action;
}

export interface StartScreenProps {
  greeting: "morning" | "day" | "evening";
  /** "Tuesday, 29 December 2026" in the reader's language. */
  date: string;
  role: { code: string; label: string };
  /** A one-time card under the heading, such as "Turn on notifications" (ADR-119). */
  notice?: ReactNode;
  /** The blocks this reader may see, built by the page. */
  blocks: Partial<Record<HomeBlockId, ReactNode>>;
  audience: HomeAudience;
  stored: HomeLayout | null;
  saveLayout: Action;
  /** Absent when no block shows refreshed figures. */
  refresh?: StartRefresh;
}

export function StartScreen(props: StartScreenProps) {
  const { greeting, date, role, blocks, audience, refresh, saveLayout } = props;
  const t = useTranslations("start");
  const available = HOME_BLOCKS.filter((id) => blocks[id] !== undefined);
  const [stored, setStored] = useState(props.stored);
  const [draft, setDraft] = useState<ResolvedLayout | null>(null);
  const customize = useRef<HTMLButtonElement>(null);
  // Hiding or bringing back removes the pressed button: the focus goes to the hidden blocks.
  const hiddenBlocks = useRef<HTMLDivElement>(null);
  const focusHidden = () => hiddenBlocks.current?.focus({ preventScroll: true });
  // Here, not in the heading: customizing while the figures refresh keeps the wait.
  const refreshing = useRefreshRequest(refresh);
  const layout = draft ?? resolveLayout(available, audience, stored);

  const items = spanBlocks(layout.visible).map(({ id, span }) => ({
    id,
    span,
    label: t(`blocks.${id}`),
    content: blocks[id],
  }));

  const close = () => {
    setDraft(null);
    // The button comes back in the next paint.
    requestAnimationFrame(() => customize.current?.focus());
  };

  return (
    <>
      {draft ? (
        <CustomizeHeader
          draft={draft}
          setDraft={setDraft}
          hiddenRef={hiddenBlocks}
          onShow={(id) => {
            setDraft({
              visible: [...draft.visible, id],
              hidden: draft.hidden.filter((x) => x !== id),
            });
            focusHidden();
          }}
          initial={defaultLayout(available, audience)}
          save={saveLayout}
          onSaved={(next) => {
            setStored(next);
            close();
          }}
          onCancel={close}
        />
      ) : (
        <Heading
          title={t(`greeting.${greeting}`)}
          date={date}
          role={role}
          refresh={refresh}
          refreshing={refreshing}
          customize={
            <Button
              ref={customize}
              variant="secondary"
              iconLeft={<SlidersHorizontal />}
              onClick={() => setDraft(layout)}
            >
              {t("customize")}
            </Button>
          }
        />
      )}
      {draft ? null : props.notice}
      <ArrangeGrid
        aria-label={t("blocksLabel")}
        items={items}
        editing={draft !== null}
        onMove={(id, index) =>
          setDraft({ ...layout, visible: moveBlock(layout.visible, id as HomeBlockId, index) })
        }
        onHide={(id) => {
          setDraft({
            visible: layout.visible.filter((x) => x !== id),
            hidden: [...layout.hidden, id as HomeBlockId],
          });
          focusHidden();
        }}
      />
    </>
  );
}

function Heading({
  title,
  date,
  role,
  refresh,
  refreshing: { waiting, slow, start },
  customize,
}: Pick<StartScreenProps, "date" | "role" | "refresh"> & {
  title: string;
  refreshing: ReturnType<typeof useRefreshRequest>;
  customize: ReactNode;
}) {
  const t = useTranslations("overview");
  const ta = useTranslations("auth");
  const { asOf = null, lastFailedAt = null, now = "" } = refresh ?? {};
  const failedSince = lastFailedAt !== null && (asOf === null || lastFailedAt > asOf);
  const stale =
    refresh !== undefined &&
    (asOf === null || failedSince || Date.parse(now) - Date.parse(asOf) > STALE_AFTER_MS);

  return (
    <>
      <PageHeader
        title={title}
        description={date}
        meta={
          <>
            <span data-testid="signed-in-role" data-role={role.code}>
              {ta("signedInAs", { role: role.label })}
            </span>
            {refresh ? (
              <span>
                {asOf ? (
                  <>
                    {t("asOf")} <DateText value={asOf} format="datetime" />
                  </>
                ) : (
                  t("neverRefreshed")
                )}
              </span>
            ) : null}
          </>
        }
        actions={
          <>
            {refresh?.request ? (
              <Button
                variant="secondary"
                iconLeft={<RefreshCw />}
                loading={waiting && !slow}
                onClick={() => void start()}
              >
                {t("refresh")}
              </Button>
            ) : null}
            {customize}
          </>
        }
      />
      {stale ? (
        <Alert tone="warning" title={t("staleTitle")}>
          {failedSince ? t("staleFailed") : t("staleBody")}
        </Alert>
      ) : null}
      {slow ? <Alert tone="info" title={t("refreshSlow")} /> : null}
    </>
  );
}

/**
 * "Refresh Now": after the request the page reloads until a newer "as of"
 * arrives, or the run fails (its failure then shows as the stale warning).
 */
function useRefreshRequest(refresh: StartRefresh | undefined) {
  const t = useTranslations("overview");
  const run = useActionRunner();
  const [asked, setAsked] = useState<{ asOf: string | null; at: string } | null>(null);
  const asOf = refresh?.asOf ?? null;
  const failed = refresh?.lastFailedAt ?? null;
  const waiting = asked !== null && asked.asOf === asOf && !(failed !== null && failed > asked.at);
  const slow = useRefreshWhile(waiting);
  const start = async () => {
    const request = refresh?.request;
    if (!request) return;
    try {
      // A refresh within the last minute comes back as a rate_limited problem.
      await run(() => request({}), t("refreshQueued"));
      setAsked({ asOf, at: new Date().toISOString() });
    } catch {
      // The runner already showed the problem.
    }
  };
  return { waiting, slow, start };
}

function CustomizeHeader({
  draft,
  setDraft,
  hiddenRef,
  onShow,
  initial,
  save,
  onSaved,
  onCancel,
}: {
  draft: ResolvedLayout;
  setDraft: (next: ResolvedLayout) => void;
  hiddenRef: Ref<HTMLDivElement>;
  onShow: (id: HomeBlockId) => void;
  /** The arrangement the reader's work starts with ("As It Was"). */
  initial: ResolvedLayout;
  save: Action;
  onSaved: (stored: HomeLayout | null) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("start");
  const run = useActionRunner();
  const [saving, setSaving] = useState(false);
  const isInitial = draft.visible.join() === initial.visible.join();

  const done = async () => {
    // Nothing is kept for the default arrangement, so it follows later changes to it.
    const layout = isInitial ? null : toStoredLayout(draft);
    setSaving(true);
    try {
      await run(() => save({ layout }), t("saved"));
      onSaved(layout);
    } catch {
      // The runner already showed the problem; the draft stays.
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title={t("customizeTitle")}
        description={t("customizeHint")}
        actions={
          <>
            <Button variant="ghost" onClick={onCancel} disabled={saving}>
              {t("cancel")}
            </Button>
            <Button
              variant="secondary"
              iconLeft={<RotateCcw />}
              disabled={saving || isInitial}
              onClick={() => setDraft(initial)}
            >
              {t("reset")}
            </Button>
            <Button iconLeft={<Check />} loading={saving} onClick={() => void done()}>
              {t("done")}
            </Button>
          </>
        }
      />
      <Card title={t("hiddenTitle")} description={t("hiddenHint")}>
        <div ref={hiddenRef} tabIndex={-1} role="group" aria-label={t("hiddenTitle")}>
          {draft.hidden.length ? (
            <ul className="flex flex-wrap gap-2">
              {draft.hidden.map((id) => (
                <li key={id}>
                  <Button
                    size="sm"
                    variant="secondary"
                    iconLeft={<Eye />}
                    aria-label={t("show", { block: t(`blocks.${id}`) })}
                    onClick={() => onShow(id)}
                  >
                    {t(`blocks.${id}`)}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-secondary text-text-muted">{t("hiddenNone")}</p>
          )}
        </div>
      </Card>
    </>
  );
}
