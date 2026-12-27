"use client";

import { ChevronRight, Download, Folder } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  DateText,
  EmptyState,
  Field,
  formatBytes,
  Input,
} from "@/ui";

import { FileKindIcon } from "./files-items";

export type PublicLinkNotice = "wrong" | "wait" | "file" | "failed";

export type PublicLinkView =
  | { status: "gone" }
  | { status: "locked" }
  | {
      status: "open";
      expiresAt: string;
      name: string;
      path: { id: string; name: string }[];
      folders: { id: string; name: string }[];
      files: { id: string; name: string; mimeType: string; sizeBytes: number }[];
    };

/**
 * What a visitor without an account sees at the address of an external link
 * (ADR-111). Before the password nothing about what is behind it. The form
 * and the downloads are plain, so the page works without scripts.
 */
export function PublicLink({
  token,
  view,
  notice,
}: {
  token: string;
  view: PublicLinkView;
  notice: PublicLinkNotice | null;
}) {
  const t = useTranslations("files.public");
  const locale = useLocale();
  const api = `/api/v1/public/links/${encodeURIComponent(token)}`;

  if (view.status === "gone") {
    return (
      <div className="w-full max-w-sm">
        <Card title={t("gone")} description={t("goneHint")} />
      </div>
    );
  }

  if (view.status === "locked") {
    return (
      <div className="w-full max-w-sm">
        <Card title={t("title")} description={t("intro")}>
          <form method="post" action={api} className="flex flex-col gap-field">
            {notice && notice !== "file" ? <Alert tone="danger" title={t(notice)} /> : null}
            <input type="hidden" name="locale" value={locale} />
            <Field label={t("password")} required>
              {(control) => (
                <Input
                  {...control}
                  type="password"
                  name="password"
                  required
                  maxLength={200}
                  autoComplete="off"
                  autoFocus
                />
              )}
            </Field>
            <Button type="submit">{t("open")}</Button>
          </form>
        </Card>
      </div>
    );
  }

  const page = `/s/${encodeURIComponent(token)}`;
  const up = view.path.slice(0, -1);
  const heading = view.path.at(-1)?.name ?? view.name;
  return (
    <div className="flex w-full max-w-2xl flex-col gap-4">
      {notice === "file" || notice === "failed" ? <Alert tone="warning" title={t(notice)} /> : null}
      <header className="flex flex-col gap-1">
        {up.length > 0 ? (
          <nav aria-label={t("path")}>
            <ol className="flex flex-wrap items-center gap-2 text-body text-text-muted">
              {up.map((p, i) => (
                <li key={p.id} className="flex items-center gap-2">
                  <Link
                    href={i === 0 ? page : `${page}?folder=${p.id}`}
                    className="hover:text-text hover:underline"
                  >
                    {p.name}
                  </Link>
                  <ChevronRight className="size-4 shrink-0" aria-hidden />
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <h1 className="text-page-title break-words text-text">{heading}</h1>
        <p className="text-body text-text-muted">
          {t("until")} <DateText value={view.expiresAt} format="datetime" />
        </p>
      </header>
      <Card padding="none" className="overflow-hidden">
        {view.folders.length + view.files.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <ul aria-label={t("contents")} className="divide-y divide-border">
            {view.folders.map((f) => (
              <li key={f.id} className="flex min-h-12 items-center gap-3 px-4 py-2 text-body">
                <Folder className="size-5 shrink-0 text-primary" aria-hidden />
                <Link
                  href={`${page}?folder=${f.id}`}
                  className="min-w-0 break-words hover:underline"
                >
                  {f.name}
                </Link>
              </li>
            ))}
            {view.files.map((f) => (
              <li key={f.id} className="flex min-h-12 items-center gap-3 px-4 py-2 text-body">
                <FileKindIcon mimeType={f.mimeType} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words text-text">{f.name}</span>
                  <span className="text-secondary text-text-muted">{formatBytes(f.sizeBytes)}</span>
                </span>
                <a
                  href={`${api}/files/${f.id}?l=${locale}`}
                  aria-label={t("downloadFile", { name: f.name })}
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  <Download aria-hidden />
                  {t("download")}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
