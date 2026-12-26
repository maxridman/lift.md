"use client";

import { Archive, Check, Pencil, Send, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  MediaGallery,
  PageHeader,
  StatusBadge,
  type StoredFileItem,
  useActionRunner,
} from "@/ui";

import type { PostKind, PostStatus } from "../engine/news";
import { type NewsFormValues, NewsFormDrawer } from "./news-form";

export interface NewsPostView {
  id: string;
  version: number;
  kind: PostKind;
  status: PostStatus;
  title: string;
  body: string;
  declineReason: string | null;
  pinnedUntil: string | null;
  author: string;
  publishedAt: string | null;
  image: StoredFileItem | null;
  read: boolean;
  /** Important posts, for their author and publishers. */
  readers: { read: { name: string; at: string }[]; notRead: string[] } | null;
  form: NewsFormValues;
}

export interface NewsPostActions {
  save: (values: unknown) => Promise<ActionResult<{ id: string; status: string }>>;
  decline: (values: unknown) => Promise<ActionResult<null>>;
  archive: (values: unknown) => Promise<ActionResult<null>>;
  markRead: (values: unknown) => Promise<ActionResult<{ marked: number }>>;
}

/**
 * One company news item (ADR-100 part B): the text and picture; "I have read
 * it" on Important; for its author and publishers who has read it; Edit,
 * Publish or Decline a proposal, and Archive.
 */
export function NewsPostScreen({
  post: p,
  canEdit,
  canDecide,
  canArchive,
  canPublish,
  actions,
}: {
  post: NewsPostView;
  canEdit: boolean;
  canDecide: boolean;
  canArchive: boolean;
  canPublish: boolean;
  actions: NewsPostActions;
}) {
  const t = useTranslations("news");
  const router = useRouter();
  const run = useActionRunner();
  const [editing, setEditing] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [busy, setBusy] = useState(false);

  const act = (call: () => Promise<ActionResult<unknown>>, done: string) => {
    setBusy(true);
    return run(call, done).finally(() => setBusy(false));
  };
  const publish = () =>
    void act(
      () =>
        actions.save({
          id: p.id,
          version: p.version,
          kind: p.form.kind,
          titleRo: p.form.title.ro,
          titleRu: p.form.title.ru,
          titleEn: p.form.title.en,
          bodyRo: p.form.body.ro,
          bodyRu: p.form.body.ru,
          bodyEn: p.form.body.en,
          imageFileIds: p.form.imageFileIds,
          pinnedUntil: p.form.pinnedUntil,
          action: "publish",
        }),
      t("published"),
    ).catch(() => undefined);

  return (
    <>
      <PageHeader
        title={p.title}
        breadcrumbs={[{ label: t("pageTitle"), href: "/news" }, { label: t(`kinds.${p.kind}`) }]}
        status={
          p.status === "published" ? (
            <Badge tone={p.kind === "important" ? "warning" : "neutral"}>
              {t(`kinds.${p.kind}`)}
            </Badge>
          ) : (
            <StatusBadge domain="newsPost" status={p.status} size="md" />
          )
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {canDecide ? (
              <>
                <Button
                  data-guide="news.publish"
                  iconLeft={<Send />}
                  disabled={busy}
                  onClick={publish}
                >
                  {t("publish")}
                </Button>
                <Button variant="secondary" iconLeft={<X />} onClick={() => setDeclining(true)}>
                  {t("decline")}
                </Button>
              </>
            ) : null}
            {canEdit ? (
              <Button variant="secondary" iconLeft={<Pencil />} onClick={() => setEditing(true)}>
                {t("edit")}
              </Button>
            ) : null}
            {canArchive ? (
              <Button variant="secondary" iconLeft={<Archive />} onClick={() => setArchiving(true)}>
                {t("archive")}
              </Button>
            ) : null}
          </div>
        }
      />
      <div className="flex max-w-4xl flex-col gap-section">
        {p.status === "declined" && p.declineReason ? (
          <Alert tone="info" title={t("declinedBecause")}>
            {p.declineReason}
          </Alert>
        ) : null}
        {p.status === "proposed" ? <Alert tone="warning" title={t("waiting")} /> : null}
        <Card>
          <div className="flex flex-col gap-4">
            <DescriptionList
              items={[
                { label: t("author"), value: p.author },
                ...(p.publishedAt
                  ? [
                      {
                        label: t("publishedAt"),
                        value: <DateText value={p.publishedAt} format="datetime" />,
                      },
                    ]
                  : []),
                ...(p.pinnedUntil
                  ? [
                      {
                        label: t("pinnedUntil"),
                        value: <DateText value={p.pinnedUntil} format="date" />,
                      },
                    ]
                  : []),
              ]}
            />
            <p className="text-body whitespace-pre-line text-text" data-testid="news-body">
              {p.body}
            </p>
            {p.image ? <MediaGallery files={[p.image]} /> : null}
          </div>
        </Card>
        {p.kind === "important" && p.status === "published" ? (
          <Card>
            {p.read ? (
              <p className="flex items-center gap-2 text-body text-success">
                <Check aria-hidden className="size-4" /> {t("youRead")}
              </p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-body text-text-muted">{t("readHint")}</p>
                <Button
                  iconLeft={<Check />}
                  disabled={busy}
                  onClick={() =>
                    void act(() => actions.markRead({ keys: [`post:${p.id}`] }), t("thanks")).catch(
                      () => undefined,
                    )
                  }
                >
                  {t("iHaveRead")}
                </Button>
              </div>
            )}
          </Card>
        ) : null}
        {p.readers ? (
          <Card
            title={t("readersTitle", {
              read: p.readers.read.length,
              total: p.readers.read.length + p.readers.notRead.length,
            })}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="mb-2 text-label font-medium text-text">{t("haveRead")}</h3>
                <ul className="flex flex-col gap-1 text-body">
                  {p.readers.read.map((r) => (
                    <li key={`${r.name}-${r.at}`} className="flex justify-between gap-2">
                      <span>{r.name}</span>
                      <span className="text-text-muted">
                        <DateText value={r.at} format="relative" />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-2 text-label font-medium text-text">{t("notYetRead")}</h3>
                <ul className="flex flex-col gap-1 text-body text-text-muted">
                  {p.readers.notRead.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>
        ) : null}
      </div>
      {editing ? (
        <NewsFormDrawer
          open
          onOpenChange={setEditing}
          values={p.form}
          canPublish={canPublish}
          action={actions.save}
        />
      ) : null}
      <ConfirmDialog
        open={declining}
        onOpenChange={setDeclining}
        title={t("declineTitle")}
        description={t("declineHint")}
        confirmLabel={t("decline")}
        requireReason
        onConfirm={async (reason) => {
          await run(() => actions.decline({ id: p.id, version: p.version, reason }), t("declined"));
        }}
      />
      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title={t("archiveTitle")}
        description={t("archiveHint")}
        confirmLabel={t("archive")}
        tone="danger"
        onConfirm={async () => {
          await run(() => actions.archive({ id: p.id, version: p.version }), t("archived"));
          router.push("/news");
        }}
      />
    </>
  );
}
