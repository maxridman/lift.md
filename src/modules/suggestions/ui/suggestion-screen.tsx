"use client";

import { ArrowRightLeft, ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Badge,
  Button,
  Card,
  DateText,
  DescriptionList,
  MediaGallery,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  type StoredFileItem,
  Textarea,
  useActionRunner,
} from "@/ui";

import { MAX_COMMENT, SUGGESTION_STATUSES, textKeys } from "../engine/suggestions";
import { setSuggestionStatusSchema } from "../schemas";
import type { SuggestionView } from "./suggestions-screen";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface SuggestionDetailView extends Omit<SuggestionView, "comments"> {
  version: number;
  pagePath: string | null;
  currentText: string | null;
  proposalText: string;
  benefitText: string | null;
  declineReason: string | null;
  duplicateOf: { id: string; number: number } | null;
  files: StoredFileItem[];
  thread: { id: string; author: string; fromManager: boolean; body: string; createdAt: string }[];
}

/**
 * One improvement request (ADR-100 part C): what was asked and why, files,
 * support, the comment thread between the author and the Global Admin, and
 * for the Global Admin the status form.
 */
export function SuggestionScreen({
  request: r,
  backHref,
  canComment,
  canManage,
  actions,
}: {
  request: SuggestionDetailView;
  backHref: string;
  canComment: boolean;
  canManage: boolean;
  actions: { support: Action; comment: Action; setStatus: Action };
}) {
  const t = useTranslations("suggestions");
  const ts = useTranslations("status.suggestion");
  const run = useActionRunner();
  const [supporting, setSupporting] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [moving, setMoving] = useState(false);

  const comment = async () => {
    setSending(true);
    try {
      await run(() => actions.comment({ id: r.id, body }), t("commented"));
      setBody("");
    } catch {
      // The runner already showed the problem.
    } finally {
      setSending(false);
    }
  };

  const texts = textKeys(r.kind);
  const showsPlan =
    r.plannedVersion &&
    (r.status === "planned" || r.status === "in_progress" || r.status === "done");

  return (
    <>
      <PageHeader
        title={`#${r.number} ${r.title}`}
        breadcrumbs={[
          { label: t(canManage ? "manageTitle" : "pageTitle"), href: backHref },
          { label: `#${r.number}` },
        ]}
        status={<StatusBadge domain="suggestion" status={r.status} size="md" />}
        actions={
          <div className="flex flex-wrap gap-2">
            {r.mine ? null : (
              <Button
                variant={r.voted ? "primary" : "secondary"}
                iconLeft={<ThumbsUp />}
                aria-pressed={r.voted}
                disabled={supporting}
                onClick={() => {
                  setSupporting(true);
                  void run(
                    () => actions.support({ id: r.id, support: !r.voted }),
                    r.voted ? t("unsupported") : t("supported"),
                  )
                    .catch(() => undefined)
                    .finally(() => setSupporting(false));
                }}
              >
                {t("supportButton", { n: r.votes })}
              </Button>
            )}
            {canManage ? (
              <Button
                data-guide="suggestions.status"
                iconLeft={<ArrowRightLeft />}
                onClick={() => setMoving(true)}
              >
                {t("changeStatus")}
              </Button>
            ) : null}
          </div>
        }
      />
      <div className="flex max-w-4xl flex-col gap-section">
        {r.status === "declined" && r.declineReason ? (
          <Alert tone="info" title={t("declinedBecause")}>
            {r.declineReason}
          </Alert>
        ) : null}
        {r.status === "duplicate" && r.duplicateOf ? (
          <Alert tone="info">
            {t("duplicateOf")}{" "}
            <Link
              href={`/suggestions/${r.duplicateOf.id}`}
              className="text-primary hover:underline"
            >
              #{r.duplicateOf.number}
            </Link>
          </Alert>
        ) : null}
        <Card>
          <DescriptionList
            items={[
              { label: t("kind"), value: <Badge tone="neutral">{t(`kinds.${r.kind}`)}</Badge> },
              {
                label: t("window"),
                value: r.pageLabel ? (
                  r.pagePath && !r.pagePath.includes("[") ? (
                    <Link href={r.pagePath} className="text-primary hover:underline">
                      {r.pageLabel}
                    </Link>
                  ) : (
                    r.pageLabel
                  )
                ) : (
                  "—"
                ),
              },
              { label: t("author"), value: `${r.author} · ${r.department}` },
              { label: t("createdAt"), value: <DateText value={r.createdAt} format="datetime" /> },
              { label: t("urgency"), value: t(`urgencies.${r.urgency}`) },
              { label: t("support"), value: t("votes", { n: r.votes }) },
              ...(showsPlan ? [{ label: t("plannedVersion"), value: r.plannedVersion }] : []),
              ...(r.currentText
                ? [{ label: t(texts.current), value: <Text text={r.currentText} />, wide: true }]
                : []),
              { label: t(texts.proposal), value: <Text text={r.proposalText} />, wide: true },
              ...(r.benefitText
                ? [{ label: t(texts.benefit), value: <Text text={r.benefitText} />, wide: true }]
                : []),
            ]}
          />
        </Card>
        {r.files.length ? (
          <Card title={t("files")}>
            <MediaGallery files={r.files} />
          </Card>
        ) : null}
        <Card title={t("comments")}>
          <div className="flex flex-col gap-4">
            {r.thread.length === 0 ? (
              <p className="text-body text-text-muted">{t("noComments")}</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {r.thread.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-col gap-1 rounded-md border border-border p-3"
                  >
                    <span className="flex flex-wrap items-center gap-2 text-secondary text-text-muted">
                      <span className="font-medium text-text">{c.author}</span>
                      {c.fromManager ? <Badge tone="primary">{t("manager")}</Badge> : null}
                      <DateText value={c.createdAt} format="relative" />
                    </span>
                    <Text text={c.body} />
                  </li>
                ))}
              </ol>
            )}
            {canComment ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (body.trim()) void comment();
                }}
              >
                <Textarea
                  data-guide="suggestions.comment"
                  aria-label={t("commentLabel")}
                  placeholder={t("commentLabel")}
                  value={body}
                  maxLength={MAX_COMMENT}
                  onChange={(e) => setBody(e.target.value)}
                />
                <div>
                  <Button
                    data-guide="suggestions.comment-add"
                    type="submit"
                    loading={sending}
                    disabled={!body.trim()}
                  >
                    {t("addComment")}
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-secondary text-text-muted">{t("commentsWho")}</p>
            )}
          </div>
        </Card>
      </div>
      {moving ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setMoving(false)}
          formId="suggestion-status"
          title={`${t("changeStatus")} · #${r.number}`}
          intro={t("changeStatusIntro")}
          schema={setSuggestionStatusSchema}
          defaults={{
            id: r.id,
            version: r.version,
            status: r.status === "new" ? "review" : r.status,
            plannedVersion: r.plannedVersion ?? "",
            declineReason: r.declineReason ?? "",
            duplicateOfNumber: r.duplicateOf?.number ?? null,
          }}
          fields={[
            {
              name: "status",
              label: t("status"),
              kind: "select",
              required: true,
              options: SUGGESTION_STATUSES.map((s) => ({ value: s, label: ts(s) })),
            },
            {
              name: "plannedVersion",
              label: t("plannedVersion"),
              hint: t("plannedVersionHint"),
              when: (v) =>
                v.status === "planned" || v.status === "in_progress" || v.status === "done",
            },
            {
              name: "declineReason",
              label: t("declineReason"),
              kind: "textarea",
              required: true,
              when: (v) => v.status === "declined",
            },
            {
              name: "duplicateOfNumber",
              label: t("duplicateNumber"),
              kind: "int",
              required: true,
              when: (v) => v.status === "duplicate",
            },
          ]}
          action={actions.setStatus}
          success={t("statusSaved")}
        />
      ) : null}
    </>
  );
}

/** Plain text with its line breaks (no Markdown, nothing rendered as HTML). */
function Text({ text }: { text: string }) {
  return <p className="text-body whitespace-pre-line text-text">{text}</p>;
}
