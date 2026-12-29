"use client";

import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { PdfFrame } from "../data/pdf-frame";
import { IconButton } from "../primitives/button";
import { Dialog } from "../primitives/dialog";
import { fileHref, type StoredFileItem } from "./file-list";

/**
 * Photos, videos and PDFs opened in place (Max, 2026-12-13: a new tab is
 * inconvenient). A PDF is drawn by `PdfFrame`, from the file's own URL with
 * `?view=1`. The arrow keys and the buttons step through the set and wrap
 * around; "Open original" still offers the full file.
 */
export function MediaViewer({
  files,
  index,
  onIndexChange,
}: {
  files: StoredFileItem[];
  /** The open file, or null when the viewer is closed. */
  index: number | null;
  onIndexChange: (index: number | null) => void;
}) {
  const t = useTranslations("ui.files");
  const file = index === null ? undefined : files[index];
  const total = files.length;
  const isPdf = file?.mimeType === "application/pdf";

  useEffect(() => {
    if (index === null || total < 2) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      // Arrows on a focused video seek it, and on a focused PDF page scroll it.
      if (by === 0 || event.target instanceof HTMLMediaElement) return;
      if (event.target instanceof Element && event.target.closest("[role=document]")) return;
      event.preventDefault();
      onIndexChange((index + by + total) % total);
    };
    // Capture: the dialog stops arrow keys from bubbling.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [index, total, onIndexChange]);

  const step = (by: number) => {
    if (index !== null) onIndexChange((index + by + total) % total);
  };

  return (
    <Dialog
      open={file !== undefined}
      onOpenChange={(open) => {
        if (!open) onIndexChange(null);
      }}
      title={file?.name ?? ""}
      size="lg"
      footer={
        file && !(isPdf && total < 2) ? (
          <div className="flex w-full items-center gap-2">
            {total > 1 ? (
              <>
                <IconButton
                  label={t("viewer.previous")}
                  variant="secondary"
                  onClick={() => step(-1)}
                >
                  <ChevronLeft />
                </IconButton>
                <span className="text-secondary text-text-muted numeric">
                  {t("viewer.position", { n: (index ?? 0) + 1, total })}
                </span>
                <IconButton label={t("viewer.next")} variant="secondary" onClick={() => step(1)}>
                  <ChevronRight />
                </IconButton>
              </>
            ) : null}
            {/* A PDF's own bar has this link. */}
            {isPdf ? null : (
              <a
                href={file.href ?? fileHref(file.id)}
                target="_blank"
                rel="noopener noreferrer"
                className="ms-auto inline-flex items-center gap-1.5 text-secondary text-primary hover:underline"
              >
                <ExternalLink aria-hidden className="size-3.5" />
                {t("viewer.original")}
              </a>
            )}
          </div>
        ) : null
      }
    >
      {file && isPdf ? (
        <PdfFrame
          key={file.id}
          src={`${file.href ?? fileHref(file.id)}?view=1`}
          title={file.name}
          openLabel={t("viewer.original")}
        />
      ) : file ? (
        <div className="flex items-center justify-center">
          {file.mimeType.startsWith("video/") ? (
            <video
              key={file.id}
              controls
              autoPlay
              playsInline
              src={file.href ?? fileHref(file.id)}
              aria-label={file.name}
              className="max-h-media w-full rounded-md bg-surface-muted"
            />
          ) : (
            // A redirect to a short-lived storage URL: next/image can't optimize it.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={file.id}
              src={file.href ?? fileHref(file.id)}
              alt={file.name}
              className="max-h-media max-w-full rounded-md object-contain"
            />
          )}
        </div>
      ) : null}
    </Dialog>
  );
}
