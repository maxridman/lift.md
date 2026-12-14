"use client";

import { Download, FileText, Film, Image as ImageIcon, Mic, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { cn } from "../lib/cn";
import { formatBytes } from "./format-bytes";
import { MediaViewer } from "./media-viewer";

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
  /** Where the file is served, when not the generic files route (e.g. Files entries). */
  href?: string;
  /** A voice note's words, once transcribed (shown under its player). */
  transcript?: string;
}

export const fileHref = (id: string) => `/api/v1/files/${encodeURIComponent(id)}`;
const hrefOf = (file: StoredFileItem) => file.href ?? fileHref(file.id);

function TypeIcon({ mimeType }: { mimeType: string }) {
  const Icon = mimeType.startsWith("image/")
    ? ImageIcon
    : mimeType.startsWith("video/")
      ? Film
      : mimeType.startsWith("audio/")
        ? Mic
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
            href={hrefOf(file)}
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
const isViewable = (file: StoredFileItem) =>
  file.mimeType.startsWith("image/") || file.mimeType.startsWith("video/");
const isAudio = (file: StoredFileItem) => file.mimeType.startsWith("audio/");

/**
 * Photo and video thumbnails that open in the in-page `MediaViewer`; other
 * files are named tiles that download. `sm` is a row of small thumbnails for
 * cards (Telegram queries); `md` a square grid.
 */
export function MediaGallery({
  files,
  size = "md",
  className,
}: {
  files: StoredFileItem[];
  size?: "sm" | "md";
  className?: string;
}) {
  const t = useTranslations("ui.files");
  const [open, setOpen] = useState<number | null>(null);
  const viewable = files.filter(isViewable);
  const audio = files.filter(isAudio);
  const tiles = files.filter((file) => !isAudio(file));
  if (files.length === 0) return <p className="text-secondary text-text-muted">{t("none")}</p>;
  const tile = cn(
    "overflow-hidden rounded-md border border-border bg-surface-muted",
    size === "sm" ? "size-20 shrink-0" : "aspect-square",
  );
  return (
    <>
      {audio.length > 0 ? (
        <ul
          className={cn("flex flex-col gap-2", tiles.length > 0 && "mb-2")}
          data-slot="audio-list"
        >
          {audio.map((file) => (
            <li
              key={file.id}
              className="flex flex-col gap-1 rounded-md border border-border bg-surface px-3 py-2"
            >
              <span className="flex items-center gap-2 text-secondary text-text-muted">
                <Mic aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{file.name}</span>
              </span>
              <audio
                controls
                preload="none"
                src={hrefOf(file)}
                aria-label={t("listen", { name: file.name })}
                className="w-full"
              />
              {file.transcript ? (
                <figure className="flex flex-col gap-0.5">
                  <figcaption className="text-secondary text-text-muted">
                    {t("transcript")}
                  </figcaption>
                  <blockquote className="text-body whitespace-pre-line text-text">
                    {file.transcript}
                  </blockquote>
                </figure>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {tiles.length > 0 ? (
        <ul
          className={cn(
            size === "sm"
              ? "flex flex-wrap gap-2"
              : "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4",
            className,
          )}
          data-slot="media-gallery"
          data-size={size}
        >
          {tiles.map((file) => (
            <li key={file.id} className={tile}>
              {isViewable(file) ? (
                <button
                  type="button"
                  aria-label={t("view", { name: file.name })}
                  onClick={() => setOpen(viewable.indexOf(file))}
                  className="group relative block size-full cursor-zoom-in hover:opacity-90"
                >
                  {file.mimeType.startsWith("video/") ? (
                    <>
                      <video
                        muted
                        preload="metadata"
                        src={hrefOf(file)}
                        aria-hidden
                        tabIndex={-1}
                        className="pointer-events-none size-full object-cover"
                      />
                      <span className="absolute inset-0 flex items-center justify-center">
                        <span className="flex size-8 items-center justify-center rounded-full bg-overlay text-on-primary">
                          <Play aria-hidden className="size-4" />
                        </span>
                      </span>
                    </>
                  ) : (
                    // A redirect to a short-lived storage URL: next/image can't optimize it.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={hrefOf(file)}
                      alt={file.name}
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  )}
                </button>
              ) : (
                <a
                  href={hrefOf(file)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex size-full flex-col items-center justify-center gap-2 p-2 text-center hover:bg-surface-hover"
                >
                  <FileText aria-hidden className="size-8 text-text-muted" />
                  <span className="line-clamp-2 text-secondary text-text">{file.name}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <MediaViewer files={viewable} index={open} onIndexChange={setOpen} />
    </>
  );
}
