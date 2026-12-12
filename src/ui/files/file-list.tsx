"use client";

import { Download, FileText, Film, Image as ImageIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "../lib/cn";
import { formatBytes } from "./format-bytes";

/**
 * Stored files: a list with downloads, and a gallery of photo and video
 * thumbnails. Every link is `/api/v1/files/{id}`, which checks the reader's
 * permission and redirects to a short-lived URL (ADR-022).
 */
export interface StoredFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
}

export const fileHref = (id: string) => `/api/v1/files/${encodeURIComponent(id)}`;

function TypeIcon({ mimeType }: { mimeType: string }) {
  const Icon = mimeType.startsWith("image/")
    ? ImageIcon
    : mimeType.startsWith("video/")
      ? Film
      : FileText;
  return <Icon aria-hidden className="size-5 shrink-0 text-text-muted" />;
}

export function FileList({ files, className }: { files: StoredFileItem[]; className?: string }) {
  const t = useTranslations("ui.files");
  if (files.length === 0) return <p className="text-secondary text-text-muted">{t("none")}</p>;
  return (
    <ul className={cn("flex flex-col gap-1", className)} data-slot="file-list">
      {files.map((file) => (
        <li key={file.id}>
          <a
            href={fileHref(file.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-md px-2 py-2 text-body text-text hover:bg-surface-hover"
          >
            <TypeIcon mimeType={file.mimeType} />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            {file.sizeBytes !== undefined && (
              <span className="text-secondary text-text-muted">{formatBytes(file.sizeBytes)}</span>
            )}
            <Download aria-hidden className="size-4 text-text-muted" />
            <span className="sr-only">{t("open", { name: file.name })}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Photos and videos as tiles; other files (PDF) as named tiles that open them. */
export function MediaGallery({
  files,
  className,
}: {
  files: StoredFileItem[];
  className?: string;
}) {
  const t = useTranslations("ui.files");
  if (files.length === 0) return <p className="text-secondary text-text-muted">{t("none")}</p>;
  return (
    <ul
      className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4", className)}
      data-slot="media-gallery"
    >
      {files.map((file) => (
        <li
          key={file.id}
          className="aspect-square overflow-hidden rounded-md border border-border bg-surface-muted"
        >
          {file.mimeType.startsWith("video/") ? (
            <video
              controls
              preload="metadata"
              src={fileHref(file.id)}
              aria-label={file.name}
              className="size-full object-cover"
            />
          ) : (
            <a
              href={fileHref(file.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex size-full flex-col items-center justify-center gap-2 p-2 text-center hover:bg-surface-hover"
            >
              {file.mimeType.startsWith("image/") ? (
                // A redirect to a short-lived storage URL: next/image can't optimize it.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={fileHref(file.id)}
                  alt={file.name}
                  loading="lazy"
                  className="size-full object-cover"
                />
              ) : (
                <>
                  <FileText aria-hidden className="size-8 text-text-muted" />
                  <span className="line-clamp-2 text-secondary text-text">{file.name}</span>
                </>
              )}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
