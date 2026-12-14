"use client";

import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  EmptyState,
  type FieldSpec,
  fileHref,
  MediaGallery,
  PageHeader,
  SchemaFormDrawer,
  type StoredFileItem,
  useActionRunner,
} from "@/ui";

import { QUERIES_LIMIT, reviewFormSchema } from "../schemas";
import type { QueryItem, QueryReport } from "../service/review";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type Option = { value: string; label: string };
export type QueriesSection = "maintenance" | "installation";

/** What the page tells the screen about each lift and project it names. */
export interface QueriesLabels {
  elevators: Record<string, { internalCode: string; address: string; clientName: string | null }>;
  projects: Record<string, { number: string; title: string }>;
}

const KINDS = ["idle_start", "idle_end", "part", "visit", "progress", "media", "other"] as const;

/**
 * Maintenance Queries and Installation Queries (M5 phase 8, F13): what the
 * field sent through Telegram, one card per report (message, transcript,
 * files) with the bot's suggestions under it. The office corrects and
 * confirms each one, which records it in the lift's or project's history,
 * or rejects it with a reason; the sender is told either way. The service
 * checks the permissions again.
 */
export function QueriesScreen({
  section,
  reports,
  full,
  labels,
  idleReasons,
  actions,
}: {
  section: QueriesSection;
  reports: QueryReport[];
  full: boolean;
  labels: QueriesLabels;
  idleReasons: readonly Option[];
  actions: { confirm: Action; reject: Action };
}) {
  const t = useTranslations("telegram.queries");
  const run = useActionRunner();
  const [confirming, setConfirming] = useState<{ item: QueryItem } | null>(null);
  const [rejecting, setRejecting] = useState<QueryItem | null>(null);
  const kind = (k: string) =>
    t(`kinds.${(KINDS as readonly string[]).includes(k) ? k : "other"}` as never);
  const labelsFor: FieldLabels = {
    day: t("fields.day"),
    dayHint: t("fields.dayHint"),
    idleReason: t("fields.idleReason"),
    text: t("fields.text"),
    partName: t("fields.partName"),
    quantity: t("fields.quantity"),
    unit: t("fields.unit"),
  };
  const fields = confirming ? fieldsFor(confirming.item, idleReasons, labelsFor) : [];

  return (
    <>
      <PageHeader title={t(`${section}Title`)} description={t(`${section}Description`)} />
      {reports.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} description={t("emptyHint")} />
        </Card>
      ) : (
        <>
          {full ? <Alert tone="info">{t("truncated", { n: QUERIES_LIMIT })}</Alert> : null}
          <ul className="flex flex-col gap-4" aria-label={t(`${section}Title`)}>
            {reports.map((r) => (
              <li key={r.visitId ?? r.messageId} data-testid="query-report">
                <Card padding="none">
                  <ReportHead report={r} labels={labels} />
                  <ul className="divide-y divide-border border-t border-border">
                    {r.suggestions.map((s) => (
                      <li
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-card py-3"
                        data-testid="query-suggestion"
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-body">
                            <span className="font-medium text-text">{kind(s.kind)}</span>
                            {s.origin === "button" ? (
                              <Badge tone="info" className="ms-2">
                                {t("fromButton")}
                              </Badge>
                            ) : null}
                          </span>
                          <ProposalText item={s} idleReasons={idleReasons} />
                        </div>
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="secondary"
                            iconLeft={<Check />}
                            onClick={() => setConfirming({ item: s })}
                          >
                            {t("confirm")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconLeft={<X />}
                            onClick={() => setRejecting(s)}
                          >
                            {t("reject")}
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}

      {confirming && fields.length > 0 ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setConfirming(null)}
          formId="confirm-query"
          title={t("confirmTitle", { what: kind(confirming.item.kind) })}
          intro={t("confirmIntro")}
          schema={reviewFormSchema}
          defaults={defaultsFor(confirming.item, idleReasons)}
          fields={fields}
          submitLabel={t("confirm")}
          action={actions.confirm}
          success={t("confirmed")}
        />
      ) : null}
      <ConfirmDialog
        open={confirming !== null && fields.length === 0}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={confirming ? t("confirmTitle", { what: kind(confirming.item.kind) }) : ""}
        description={t("acknowledgeDescription")}
        confirmLabel={t("confirm")}
        onConfirm={async () => {
          if (!confirming) return;
          const { id, version } = confirming.item;
          await run(() => actions.confirm({ id, version }), t("confirmed"));
        }}
      />
      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(o) => !o && setRejecting(null)}
        title={rejecting ? t("rejectTitle", { what: kind(rejecting.kind) }) : ""}
        description={t("rejectDescription")}
        confirmLabel={t("reject")}
        tone="danger"
        requireReason
        onConfirm={async (why) => {
          if (!rejecting) return;
          const { id, version } = rejecting;
          await run(() => actions.reject({ id, version, reason: why }), t("rejected"));
        }}
      />
    </>
  );
}

function ReportHead({ report: r, labels }: { report: QueryReport; labels: QueriesLabels }) {
  const t = useTranslations("telegram.queries");
  const target = r.target;
  const elevator = target.kind === "elevator" ? labels.elevators[target.elevatorId] : undefined;
  const project = target.kind === "project" ? labels.projects[target.projectId] : undefined;
  const files = r.media.flatMap((m) =>
    m.status === "stored" && m.fileId ? [{ ...m, fileId: m.fileId }] : [],
  );
  const held = r.media.length - files.length;
  // Photos and videos sit on the card as thumbnails and open in place
  // (Max, 2026-12-13); Telegram sends JPEG photos and MP4 videos.
  const count = { photo: 0, video: 0 };
  const visual: StoredFileItem[] = files.flatMap((m) => {
    if (m.kind !== "photo" && m.kind !== "video") return [];
    count[m.kind] += 1;
    return [
      {
        id: m.fileId,
        name: `${t(`files.${m.kind}`)} ${count[m.kind]}`,
        mimeType: m.kind === "photo" ? "image/jpeg" : "video/mp4",
      },
    ];
  });
  const other = files.filter((m) => m.kind !== "photo" && m.kind !== "video");
  const link = "font-medium text-text numeric hover:text-primary hover:underline";
  return (
    <div className="flex flex-col gap-1.5 px-card py-3">
      <span className="text-secondary">
        {target.kind === "elevator" ? (
          <Link href={`/register/elevators/${target.elevatorId}`} className={link}>
            {elevator?.internalCode ?? t("lift")}
          </Link>
        ) : target.kind === "project" ? (
          <Link href={`/projects/${target.projectId}`} className={link}>
            {project ? `${project.number} · ${project.title}` : t("project")}
          </Link>
        ) : (
          <span className="font-medium text-warning">{t("notALift")}</span>
        )}
        {elevator ? (
          <span className="text-text-muted">
            {" · "}
            {elevator.address}
            {elevator.clientName ? ` · ${elevator.clientName}` : ""}
          </span>
        ) : null}
      </span>
      {r.entries.length > 1 ? (
        // A visit (Max 2026-12-14): every message about the lift that day, in order.
        <ol className="flex flex-col gap-1.5" aria-label={t("visitMessages")}>
          {r.entries.map((e) => (
            <li key={e.messageId} className="text-body text-text">
              <span className="text-secondary text-text-muted">
                <DateText value={e.sentAt} format="datetime" />
                {" · "}
                {e.senderName ?? t("unknownSender")}
              </span>
              {e.text ? <p className="whitespace-pre-line">{e.text}</p> : null}
              {e.transcript ? (
                <p className="whitespace-pre-line">
                  <span className="text-text-muted">{t("transcript")} </span>
                  {e.transcript}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <>
          {r.text ? <p className="text-body whitespace-pre-line text-text">{r.text}</p> : null}
          {r.transcript ? (
            <p className="text-body whitespace-pre-line text-text">
              <span className="text-text-muted">{t("transcript")} </span>
              {r.transcript}
            </p>
          ) : null}
        </>
      )}
      {visual.length > 0 ? <MediaGallery files={visual} size="sm" /> : null}
      {other.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          {other.map((m) =>
            m.kind === "voice" || m.kind === "audio" ? (
              <audio
                key={m.id}
                controls
                preload="none"
                src={fileHref(m.fileId)}
                aria-label={t("voice")}
              />
            ) : (
              <a
                key={m.id}
                href={fileHref(m.fileId)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-secondary text-primary hover:underline"
              >
                {t("files.document")}
              </a>
            ),
          )}
        </div>
      ) : null}
      {held > 0 ? (
        <span className="text-secondary text-text-muted">{t("filesHeld", { n: held })}</span>
      ) : null}
      <span className="text-secondary text-text-muted">
        {r.senderName ?? t("unknownSender")}
        {" · "}
        {r.privateChat ? t("privateChat") : (r.chatTitle ?? t("group"))}
        {" · "}
        <DateText value={r.sentAt} format="datetime" />
      </span>
    </div>
  );
}

const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);

function ProposalText({ item, idleReasons }: { item: QueryItem; idleReasons: readonly Option[] }) {
  const p = item.proposal;
  const parts: string[] = [];
  const reason = str(p.reason);
  if (item.kind === "idle_start" && reason) {
    parts.push(idleReasons.find((r) => r.value === reason)?.label ?? reason);
  }
  const part = str(p.part_name);
  if (item.kind === "part" && part) {
    const qty = typeof p.quantity === "number" ? ` × ${p.quantity} ${str(p.unit) ?? ""}` : "";
    parts.push(`${part}${qty}`.trim());
  }
  const summary = str(p.summary);
  if (summary) parts.push(summary);
  if (parts.length === 0) return null;
  return <span className="text-secondary text-text-muted">{parts.join(" · ")}</span>;
}

interface FieldLabels {
  day: string;
  dayHint: string;
  idleReason: string;
  text: string;
  partName: string;
  quantity: string;
  unit: string;
}

/** The fields the office may correct for a suggestion; none: confirm it as it is. */
export function fieldsFor(
  item: QueryItem,
  idleReasons: readonly Option[],
  l: FieldLabels,
): FieldSpec[] {
  const target = item.targetKind;
  if (target === "none") return [];
  const day: FieldSpec = { name: "day", label: l.day, kind: "date", hint: l.dayHint };
  const text: FieldSpec = { name: "text", label: l.text, kind: "textarea" };
  const part: FieldSpec[] = [
    { name: "partName", label: l.partName, kind: "text" },
    { name: "quantity", label: l.quantity, kind: "text" },
    { name: "unit", label: l.unit, kind: "text" },
  ];
  if (target === "project") return item.kind === "part" ? [...part, text] : [text];
  switch (item.kind) {
    case "idle_start":
      return [
        day,
        { name: "idleReason", label: l.idleReason, kind: "select", options: idleReasons },
        text,
      ];
    case "idle_end":
      return [day];
    case "part":
      return [...part, day];
    default:
      return [text];
  }
}

/** A proposal's quantity as the form takes it (up to 3 decimals), or empty. */
function quantityText(value: unknown): string | null {
  if (typeof value !== "number" || !(value > 0) || value > 999_999_999) return null;
  const text = (Math.round(value * 1000) / 1000).toFixed(3).replace(/\.?0+$/, "");
  return text === "0" ? null : text;
}

function defaultsFor(item: QueryItem, idleReasons: readonly Option[]) {
  const p = item.proposal;
  const reason = str(p.reason);
  return {
    id: item.id,
    version: item.version,
    day: null,
    idleReason: reason && idleReasons.some((r) => r.value === reason) ? reason : null,
    text: str(p.summary),
    partName: str(p.part_name),
    quantity: quantityText(p.quantity),
    unit: str(p.unit),
  };
}
