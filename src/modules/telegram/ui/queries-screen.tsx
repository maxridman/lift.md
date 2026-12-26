"use client";

import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { addDays, todayInChisinau } from "@/platform/dates";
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
  Select,
  type StoredFileItem,
  Tabs,
  useActionRunner,
  useLiveRefresh,
} from "@/ui";

import { type ActivityBucket, QUERIES_LIMIT, reviewFormSchema } from "../schemas";
import type { ActivityPoint } from "../service/activity";
import type { QueryItem, QueryReport } from "../service/review";
import type { ReportHit, ReportMedia } from "../service/search";
import { QueriesActivity } from "./queries-activity";
import {
  LaunchBadge,
  type QueryCardActionSet,
  QueryCardButtons,
  QueryCardExtras,
  type QueryPeople,
} from "./query-card-actions";
import {
  MediaGrid,
  QueriesSearchBox,
  type QueriesView,
  SearchResults,
  useQueryParams,
  VoiceNote,
} from "./queries-search";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type Option = { value: string; label: string };
export type QueriesSection = "maintenance" | "installation";

/** What the page tells the screen about each lift and project it names. */
export interface QueriesLabels {
  elevators: Record<string, { internalCode: string; address: string; clientName: string | null }>;
  projects: Record<string, { number: string; title: string }>;
}

/**
 * A stop a technician set from Telegram that waits for the Head of
 * Servicing (it never becomes a query: it applies at once, ADR-063).
 */
export interface PendingStop {
  id: string;
  elevatorId: string;
  from: string;
  reason: string;
  reportedAt: string;
}

const NO_PEOPLE: QueryPeople = { askable: [], assignable: [], names: {}, me: null };

const KINDS = ["idle_start", "idle_end", "part", "visit", "progress", "media", "other"] as const;

/**
 * Maintenance Queries and Installation Queries (M5 phase 8, F13): what the
 * field sent through Telegram, one card per lift or project (CRM revision 1,
 * remark 7) with its messages, voice notes and photos, and the bot's
 * suggestions as status chips (Lift stopped, Part needed, Back in service,
 * Note). "Resolved" applies every chip in one go; a chip opens to correct
 * and confirm it alone, and its × rejects it with a reason. The sender is
 * told either way. The service checks the permissions again.
 */
export function QueriesScreen({
  section,
  reports,
  full,
  labels,
  idleReasons,
  actions,
  stops = [],
  activity,
  today: todayProp,
  view = "problems",
  q = "",
  day: dayParam = null,
  search = null,
  media = null,
  cardActions = {},
  people = NO_PEOPLE,
}: {
  section: QueriesSection;
  reports: QueryReport[];
  full: boolean;
  labels: QueriesLabels;
  idleReasons: readonly Option[];
  actions: { confirm: Action; reject: Action; resolve?: Action };
  /** Lifts stopped from Telegram, awaiting the Head of Servicing (Maintenance only). */
  stops?: readonly PendingStop[];
  /** The problems chart's series; without it no chart. */
  activity?: Record<ActivityBucket, ActivityPoint[]>;
  /** The business date on the server, so Today and Yesterday match after hydration. */
  today?: string;
  /** The tab, search words and day from the URL (CRM revision 2 PR G). */
  view?: QueriesView;
  q?: string;
  day?: string | null;
  /** Every report matching `q`, decided or not; null without words. */
  search?: { hits: ReportHit[]; full: boolean } | null;
  /** The section's photos and videos (the Media tab). */
  media?: { media: ReportMedia[]; full: boolean } | null;
  /** Ask, Make Task, Close and Archive (CRM revision 2 T3, ADR-090). */
  cardActions?: QueryCardActionSet;
  people?: QueryPeople;
}) {
  const t = useTranslations("telegram.queries");
  const run = useActionRunner();
  const [confirming, setConfirming] = useState<{ item: QueryItem } | null>(null);
  const [rejecting, setRejecting] = useState<QueryItem | null>(null);
  const [resolving, setResolving] = useState<QueryReport | null>(null);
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
  // One card per lift or project and day (CRM revision 1, remark 7): newest first.
  const cards = groupByTarget(reports);
  const [day, setDayState] = useState<string | null>(dayParam);
  const setParams = useQueryParams();
  // The day also filters search and photos on the server.
  const setDay = (d: string | null) => {
    setDayState(d);
    setParams({ day: d });
  };
  useLiveRefresh();
  // A pending stop shows once: on its lift's newest card (cards come newest
  // first), or as a card of its own on the day it was reported.
  const stopOn = new Map<QueryReport, PendingStop>();
  const lone: PendingStop[] = [];
  for (const p of stops) {
    const card = cards.find(
      (c) => c.target.kind === "elevator" && c.target.elevatorId === p.elevatorId,
    );
    if (card) stopOn.set(card, p);
    else lone.push(p);
  }
  const days = groupByDay(cards);
  const allDays = [
    ...new Set([...days.map((d) => d.day), ...lone.map((p) => dayOf(p.reportedAt))]),
  ].toSorted((a, b) => (a < b ? 1 : -1));
  const today = todayProp ?? dayOf(new Date());
  const dayName = (d: string) =>
    d === today ? t("today") : d === addDays(today, -1) ? t("yesterday") : null;
  // A chosen day that emptied after a decision falls back to every day.
  const active = day && allDays.includes(day) ? day : null;
  const shownDays = active ? [active] : allDays;
  const where = (r: QueryReport) =>
    r.target.kind === "elevator"
      ? (labels.elevators[r.target.elevatorId]?.internalCode ?? t("lift"))
      : r.target.kind === "project"
        ? (labels.projects[r.target.projectId]?.number ?? t("project"))
        : t("notALift");

  return (
    <>
      <PageHeader title={t(`${section}Title`)} description={t(`${section}Description`)} />
      {activity ? <QueriesActivity activity={activity} /> : null}
      <QueriesSearchBox q={q} />
      <Tabs<QueriesView>
        panels={false}
        value={view}
        onValueChange={(v) => setParams({ view: v === "problems" ? null : v })}
        items={[
          { value: "problems", label: t("problemsTab") },
          { value: "media", label: t("mediaTab") },
        ]}
      />
      {view === "media" ? (
        <MediaGrid media={media?.media ?? []} full={media?.full ?? false} labels={labels} />
      ) : q && search ? (
        <SearchResults q={q} hits={search.hits} full={search.full} labels={labels} />
      ) : allDays.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} description={t("emptyHint")} />
        </Card>
      ) : (
        <>
          {full ? <Alert tone="info">{t("truncated", { n: QUERIES_LIMIT })}</Alert> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={t("day")}
              className="w-56"
              value={active ?? "all"}
              onChange={(v) => setDay(v === "all" || v === null ? null : v)}
              options={[
                { value: "all", label: t("allDays") },
                ...allDays.map((d) => ({ value: d, label: dayName(d) ?? formatDay(d) })),
              ]}
            />
          </div>
          {shownDays.map((d) => {
            const dayCards = days.find((x) => x.day === d)?.cards ?? [];
            const dayStops = lone.filter((p) => dayOf(p.reportedAt) === d);
            return (
              <section key={d} className="flex flex-col gap-3" aria-labelledby={`day-${d}`}>
                <h2 id={`day-${d}`} className="text-card-title text-text">
                  {dayName(d) ? `${dayName(d)}, ` : ""}
                  <DateText value={d} />
                </h2>
                <ul className="flex flex-col gap-4" aria-label={formatDay(d)}>
                  {dayStops.map((p) => (
                    <li key={p.id} data-testid="query-stop">
                      <Card padding="none">
                        <div className="flex flex-col gap-1.5 px-card py-3">
                          <Link
                            href={`/register/elevators/${p.elevatorId}`}
                            className="font-medium text-text numeric hover:text-primary hover:underline"
                          >
                            {labels.elevators[p.elevatorId]?.internalCode ?? t("lift")}
                          </Link>
                          <StopNote stop={p} idleReasons={idleReasons} />
                        </div>
                      </Card>
                    </li>
                  ))}
                  {dayCards.map((r) => {
                    const stop = stopOn.get(r);
                    return (
                      <li key={r.visitId ?? r.messageId} data-testid="query-report">
                        <Card padding="none">
                          <ReportHead report={r} labels={labels} />
                          {stop ? (
                            <div className="border-t border-border px-card py-2">
                              <StopNote stop={stop} idleReasons={idleReasons} />
                            </div>
                          ) : null}
                          <QueryCardExtras report={r} people={people} />
                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-card py-3">
                            <ul
                              className="flex min-w-0 flex-wrap gap-2"
                              aria-label={t("statuses")}
                              data-testid="query-suggestions"
                            >
                              {r.suggestions.map((s) => (
                                <li
                                  key={s.id}
                                  data-testid="query-suggestion"
                                  className="flex items-center rounded-full border border-border bg-surface-muted ps-3 pe-1 text-secondary"
                                >
                                  <button
                                    type="button"
                                    className="flex items-center gap-1.5 py-1 text-start hover:text-primary"
                                    title={t("editChip")}
                                    onClick={() => setConfirming({ item: s })}
                                  >
                                    <span className="font-medium text-text">{kind(s.kind)}</span>
                                    {s.origin === "button" ? (
                                      <Badge tone="info">{t("fromButton")}</Badge>
                                    ) : null}
                                    <ProposalText item={s} idleReasons={idleReasons} />
                                    <LaunchBadge blocks={s.blocksLaunch} />
                                  </button>
                                  <button
                                    data-guide="queries.reject"
                                    type="button"
                                    aria-label={t("removeChip", { what: kind(s.kind) })}
                                    className="ms-1 rounded-full p-1 text-text-muted hover:bg-surface-hover hover:text-danger"
                                    onClick={() => setRejecting(s)}
                                  >
                                    <X aria-hidden className="size-3.5" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                            <div className="flex flex-wrap items-center gap-2">
                              <QueryCardButtons
                                report={r}
                                where={where(r)}
                                actions={cardActions}
                                people={people}
                              />
                              {actions.resolve ? (
                                <Button
                                  data-guide="queries.resolve"
                                  size="sm"
                                  iconLeft={<Check />}
                                  onClick={() => setResolving(r)}
                                >
                                  {t("resolve")}
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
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
        guideId="queries.resolve-yes"
        open={resolving !== null}
        onOpenChange={(o) => !o && setResolving(null)}
        title={resolving ? t("resolveTitle", { where: where(resolving) }) : ""}
        description={
          resolving
            ? t("resolveDescription", {
                what: resolving.suggestions.map((s) => kind(s.kind)).join(", "),
              })
            : ""
        }
        confirmLabel={t("resolve")}
        onConfirm={async () => {
          if (!resolving || !actions.resolve) return;
          const items = resolving.suggestions.map(({ id, version }) => ({ id, version }));
          const resolve = actions.resolve;
          await run(() => resolve({ items }), t("resolved"));
        }}
      />
      <ConfirmDialog
        guideId="queries.reject-yes"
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

/** "14.12.2026" for a section's accessible name (the heading shows DateText). */
const formatDay = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** A technician's stop that waits for the Head of Servicing, with a link to confirm it. */
function StopNote({ stop, idleReasons }: { stop: PendingStop; idleReasons: readonly Option[] }) {
  const t = useTranslations("telegram.queries");
  const reason = idleReasons.find((o) => o.value === stop.reason)?.label ?? stop.reason;
  return (
    <p className="flex flex-wrap items-center gap-2 text-secondary">
      <Badge tone="warning">{t("stopAwaiting")}</Badge>
      <span>
        {reason} · <DateText value={stop.from} />
      </span>
      <Link href="/servicing/idle-periods" className="text-primary hover:underline">
        {t("stopOpen")}
      </Link>
    </p>
  );
}

/** The Chisinau day an instant falls on: cards and day sections go by it. */
const dayOf = (at: Date | string) => todayInChisinau(new Date(at));

/** When a card last heard from the field: its newest message. */
export function lastActivity(r: QueryReport): Date {
  return new Date(
    Math.max(new Date(r.sentAt).getTime(), ...r.entries.map((e) => new Date(e.sentAt).getTime())),
  );
}

/**
 * Merges the reports about the same lift or project on the same day into
 * one card: their messages in time order, every photo and every suggestion.
 * A report that names neither stays a card of its own. Cards come newest
 * activity first (Max, 2026-12-14); an older day's reports are a card of
 * that day.
 */
export function groupByTarget(reports: readonly QueryReport[]): QueryReport[] {
  const cards = new Map<string, QueryReport>();
  for (const r of reports) {
    const target =
      r.target.kind === "elevator"
        ? `e:${r.target.elevatorId}`
        : r.target.kind === "project"
          ? `p:${r.target.projectId}`
          : `m:${r.visitId ?? r.messageId}`;
    const key = `${dayOf(r.sentAt)}|${target}`;
    const card = cards.get(key);
    if (!card) {
      cards.set(key, { ...r, entries: entriesOf(r), suggestions: [...r.suggestions] });
      continue;
    }
    const seen = new Set(card.entries.map((e) => e.messageId));
    const entries = [...card.entries, ...entriesOf(r).filter((e) => !seen.has(e.messageId))].sort(
      (a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime(),
    );
    const media = new Set(card.media.map((m) => m.id));
    cards.set(key, {
      ...card,
      entries,
      sentAt: new Date(r.sentAt) < new Date(card.sentAt) ? r.sentAt : card.sentAt,
      media: [...card.media, ...r.media.filter((m) => !media.has(m.id))],
      suggestions: [...card.suggestions, ...r.suggestions],
    });
  }
  return [...cards.values()].toSorted(
    (a, b) => lastActivity(b).getTime() - lastActivity(a).getTime(),
  );
}

/** Pure: cards under their Chisinau day, newest day first. */
export function groupByDay(cards: readonly QueryReport[]): { day: string; cards: QueryReport[] }[] {
  const days = new Map<string, QueryReport[]>();
  for (const c of cards) {
    const day = dayOf(c.sentAt);
    days.set(day, [...(days.get(day) ?? []), c]);
  }
  return [...days.entries()]
    .toSorted(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, list]) => ({ day, cards: list }));
}

/** A report's messages with words; a single report's own text when it has no list. */
function entriesOf(r: QueryReport): QueryReport["entries"] {
  if (r.entries.length > 0) return r.entries;
  if (!(r.text ?? "").trim() && !(r.transcript ?? "").trim()) return [];
  return [
    {
      messageId: r.messageId,
      sentAt: r.sentAt,
      text: r.text,
      transcript: r.transcript,
      senderName: r.senderName,
    },
  ];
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
              <VoiceNote key={m.id} fileId={m.fileId} senderName={m.senderName} sentAt={m.sentAt} />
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
  if (target === "none" && item.kind !== "part") return [];
  const day: FieldSpec = { name: "day", label: l.day, kind: "date", hint: l.dayHint };
  const text: FieldSpec = { name: "text", label: l.text, kind: "textarea" };
  const part: FieldSpec[] = [
    { name: "partName", label: l.partName, kind: "text" },
    { name: "quantity", label: l.quantity, kind: "text" },
    { name: "unit", label: l.unit, kind: "text" },
  ];
  // A part with no lift becomes a purchase request (Max 2026-12-20), as a project's does.
  if (target === "project" || target === "none") {
    return item.kind === "part" ? [...part, text] : [text];
  }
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
