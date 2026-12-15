"use client";

import { Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { type SyntheticEvent, useEffect, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { todayInChisinau } from "@/platform/dates";
import {
  Alert,
  Button,
  Card,
  DateText,
  EmptyState,
  fileHref,
  Input,
  MediaGallery,
  type StoredFileItem,
} from "@/ui";

import { REPORT_HITS_LIMIT, REPORT_MEDIA_LIMIT } from "../schemas";
import type { ReportHit, ReportMedia } from "../service/search";
import type { QueriesLabels } from "./queries-screen";

/*
 * Search, the photo gallery, voice notes and the live refresh of the query
 * pages (CRM revision 2 PR G, ADR-084). Search words, day and tab live in
 * the URL; the server searches every report of the section.
 */

export type QueriesView = "problems" | "media";
/** While the page is open and visible it re-reads every 15 seconds. */
export const LIVE_REFRESH_MS = 15_000;

/** Re-reads the page while it is open and visible, so new Telegram messages show on their own. */
export function useLiveRefresh(ms = LIVE_REFRESH_MS): void {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, ms);
    return () => window.clearInterval(id);
  }, [router, ms]);
}

/** Sets URL parameters (empty removes them), keeping the others. */
export function useQueryParams(): (changes: Record<string, string | null>) => void {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (changes) => {
    const next = new URLSearchParams(params?.toString() ?? "");
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  };
}

/** The search box: any words from the messages, an address, client, Elevator code or sender. */
export function QueriesSearchBox({ q }: { q: string }) {
  const t = useTranslations("telegram.queries");
  const setParams = useQueryParams();
  const [value, setValue] = useState(q);
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    setParams({ q: value.trim() || null });
  };
  return (
    <form role="search" onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input
        type="search"
        aria-label={t("search")}
        placeholder={t("searchPlaceholder")}
        className="w-72"
        value={value}
        maxLength={100}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" size="sm" variant="secondary" iconLeft={<Search />}>
        {t("searchButton")}
      </Button>
      {q ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setValue("");
            setParams({ q: null });
          }}
        >
          {t("clearSearch")}
        </Button>
      ) : null}
    </form>
  );
}

function TargetLink({ target, labels }: { target: ReportHit["target"]; labels: QueriesLabels }) {
  const t = useTranslations("telegram.queries");
  const link = "font-medium text-text numeric hover:text-primary hover:underline";
  if (target.kind === "elevator") {
    const e = labels.elevators[target.elevatorId];
    return (
      <span className="text-secondary">
        <Link href={`/register/elevators/${target.elevatorId}`} className={link}>
          {e?.internalCode ?? t("lift")}
        </Link>
        {e ? (
          <span className="text-text-muted">
            {" · "}
            {e.address}
            {e.clientName ? ` · ${e.clientName}` : ""}
          </span>
        ) : null}
      </span>
    );
  }
  if (target.kind === "project") {
    const p = labels.projects[target.projectId];
    return (
      <Link href={`/projects/${target.projectId}`} className={link}>
        {p ? `${p.number} · ${p.title}` : t("project")}
      </Link>
    );
  }
  return <span className="font-medium text-warning">{t("notALift")}</span>;
}

/** Every report of the section matching the words, decided or not, newest first. */
export function SearchResults({
  q,
  hits,
  full,
  labels,
}: {
  q: string;
  hits: readonly ReportHit[];
  full: boolean;
  labels: QueriesLabels;
}) {
  const t = useTranslations("telegram.queries");
  if (hits.length === 0) {
    return (
      <Card>
        <EmptyState title={t("searchNone", { q })} description={t("searchNoneHint")} />
      </Card>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="search-results">
      <h2 id="search-results" className="text-card-title text-text">
        {t("searchResults", { count: hits.length, q })}
      </h2>
      {full ? <Alert tone="info">{t("searchTruncated", { n: REPORT_HITS_LIMIT })}</Alert> : null}
      <ul className="flex flex-col gap-3">
        {hits.map((h) => (
          <li key={h.messageId} data-testid="query-hit">
            <Card padding="none">
              <div className="flex flex-col gap-1.5 px-card py-3">
                <TargetLink target={h.target} labels={labels} />
                {h.text ? (
                  <p className="text-body whitespace-pre-line text-text">{h.text}</p>
                ) : null}
                {h.transcript ? (
                  <p className="text-body whitespace-pre-line text-text">
                    <span className="text-text-muted">{t("transcript")} </span>
                    {h.transcript}
                  </p>
                ) : null}
                <span className="text-secondary text-text-muted">
                  {h.senderName ?? t("unknownSender")}
                  {" · "}
                  {h.privateChat ? t("privateChat") : (h.chatTitle ?? t("group"))}
                  {" · "}
                  <DateText value={h.sentAt} format="datetime" />
                </span>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Every photo and video of the section's reports, by day and Elevator (or
 * project), filtered by the same words and day. "Open report" shows that
 * day's messages about it in the search.
 */
export function MediaGrid({
  media,
  full,
  labels,
}: {
  media: readonly ReportMedia[];
  full: boolean;
  labels: QueriesLabels;
}) {
  const t = useTranslations("telegram.queries");
  const pathname = usePathname();
  if (media.length === 0) {
    return (
      <Card>
        <EmptyState title={t("mediaNone")} description={t("mediaNoneHint")} />
      </Card>
    );
  }
  const groups = new Map<string, ReportMedia[]>();
  for (const m of media) {
    const target =
      m.target.kind === "elevator"
        ? m.target.elevatorId
        : m.target.kind === "project"
          ? m.target.projectId
          : `none:${m.messageId}`;
    const key = `${todayInChisinau(new Date(m.sentAt))}|${target}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  return (
    <section className="flex flex-col gap-4" aria-label={t("mediaTab")}>
      {full ? <Alert tone="info">{t("mediaTruncated", { n: REPORT_MEDIA_LIMIT })}</Alert> : null}
      {[...groups.entries()].map(([key, items]) => {
        const day = key.slice(0, 10);
        const first = items[0]!;
        const code =
          first.target.kind === "elevator"
            ? labels.elevators[first.target.elevatorId]?.internalCode
            : first.target.kind === "project"
              ? labels.projects[first.target.projectId]?.number
              : undefined;
        const open = new URLSearchParams({ day, ...(code ? { q: code } : {}) }).toString();
        const files: StoredFileItem[] = items.map((m, i) => ({
          id: m.fileId,
          name: `${t(`files.${m.kind}`)} ${i + 1}`,
          mimeType: m.kind === "photo" ? "image/jpeg" : "video/mp4",
        }));
        return (
          <Card key={key} padding="none">
            <div className="flex flex-col gap-2 px-card py-3" data-testid="media-group">
              <div className="flex flex-wrap items-center gap-2">
                <TargetLink target={first.target} labels={labels} />
                <span className="text-secondary text-text-muted">
                  <DateText value={day} />
                </span>
                <Link
                  href={`${pathname}?${open}`}
                  className="text-secondary text-primary hover:underline"
                >
                  {t("openReport")}
                </Link>
              </div>
              <MediaGallery files={files} size="sm" />
            </div>
          </Card>
        );
      })}
    </section>
  );
}

/** A voice note with who sent it and when; playing it stops any other voice note on the page. */
export function VoiceNote({
  fileId,
  senderName,
  sentAt,
}: {
  fileId: string;
  senderName: string | null;
  sentAt: Date | string;
}) {
  const t = useTranslations("telegram.queries");
  const onPlay = (e: SyntheticEvent<HTMLAudioElement>) => {
    for (const other of document.querySelectorAll<HTMLAudioElement>("audio[data-voice-note]")) {
      if (other !== e.currentTarget) other.pause();
    }
  };
  const who = senderName ?? t("unknownSender");
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="text-secondary text-text-muted">
        {who}
        {" · "}
        <DateText value={sentAt} format="datetime" />
      </figcaption>
      <audio
        data-voice-note
        controls
        preload="none"
        src={fileHref(fileId)}
        aria-label={t("voiceFrom", { name: who })}
        onPlay={onPlay}
      />
    </figure>
  );
}
