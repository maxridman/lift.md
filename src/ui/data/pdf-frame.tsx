"use client";
import { ExternalLink, ZoomIn, ZoomOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

import { cn } from "../lib/cn";
import { buttonVariants, IconButton } from "../primitives/button";
import { Skeleton } from "../primitives/skeleton";

export interface PdfFrameProps {
  /** Same-origin URL that serves the PDF inline (e.g. `/api/v1/files/{id}?view=1`). */
  src: string;
  /** Accessible name of the document, e.g. the statement number. */
  title: string;
  /** Text of the link that opens the PDF on its own, in a new tab. */
  openLabel: string;
  className?: string;
}

/** Zoom steps, as a share of the frame's width. */
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const FIT = ZOOMS.indexOf(1);

/**
 * A PDF drawn in place by pdf.js (ADR-078), so it looks the same in every
 * browser and on phones, whatever PDF program the computer has (Max
 * 2026-12-14: "open PDF not using adobe reader"). pdf.js loads only when a
 * PDF is shown; its worker is served from /pdf/ (scripts/map-assets.ts) so the
 * CSP keeps worker-src 'self'. If pdf.js can't open the file, the browser's
 * own viewer shows it in a frame instead. Give it a `key` of the src if the
 * src can change while it stays mounted.
 */
export function PdfFrame({ src, title, openLabel, className }: PdfFrameProps) {
  const t = useTranslations("ui.pdf");
  const box = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(FIT);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = `/pdf/pdf.worker.min.mjs?v=${pdfjs.version}`;
      const task = pdfjs.getDocument({ url: src, enableXfa: false });
      destroy = () => task.destroy();
      const loaded = await task.promise;
      if (!cancelled) setDoc(loaded);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [src]);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const openLink = (
    <a
      href={src}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ variant: "secondary", size: "sm" })}
    >
      <ExternalLink aria-hidden="true" />
      {openLabel}
    </a>
  );

  if (failed) {
    return (
      <div className={cn("flex flex-col gap-3", className)}>
        <iframe
          title={title}
          src={src}
          referrerPolicy="no-referrer"
          className="hidden h-screen w-full rounded-md border border-border bg-white md:block"
        />
        <div>{openLink}</div>
      </div>
    );
  }

  const pageWidth = Math.floor(width * ZOOMS[zoom]!);
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <IconButton
          label={t("zoomOut")}
          size="sm"
          variant="secondary"
          disabled={zoom === 0}
          onClick={() => setZoom((z) => Math.max(0, z - 1))}
        >
          <ZoomOut />
        </IconButton>
        <span className="min-w-12 text-center text-secondary text-text-muted numeric">
          {Math.round(ZOOMS[zoom]! * 100)}%
        </span>
        <IconButton
          label={t("zoomIn")}
          size="sm"
          variant="secondary"
          disabled={zoom === ZOOMS.length - 1}
          onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))}
        >
          <ZoomIn />
        </IconButton>
        {doc ? (
          <span className="text-secondary text-text-muted">
            {t("pages", { count: doc.numPages })}
          </span>
        ) : null}
        <span className="ms-auto">{openLink}</span>
      </div>
      <div
        ref={box}
        role="document"
        // Focusable, so the keyboard can scroll a long or zoomed document.
        tabIndex={0}
        aria-label={title}
        aria-busy={!doc}
        className="flex max-h-screen flex-col items-center gap-3 overflow-auto rounded-md border border-border bg-surface-muted p-2"
      >
        {doc && pageWidth > 0 ? (
          Array.from({ length: doc.numPages }, (_, i) => (
            <PdfPage
              key={i}
              doc={doc}
              number={i + 1}
              width={pageWidth}
              label={t("page", { page: i + 1, count: doc.numPages })}
            />
          ))
        ) : (
          <Skeleton shape="block" rows={3} />
        )}
      </div>
    </div>
  );
}

/** Height to width of an A4 page, held until the page itself is known. */
const A4 = Math.SQRT2;

/**
 * One page. Only pages near the visible part hold a drawing: a scan of a few
 * hundred pages would otherwise take more memory than a phone has.
 */
function PdfPage({
  doc,
  number,
  width,
  label,
}: {
  doc: PDFDocumentProxy;
  number: number;
  width: number;
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const el = canvas.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)?.isIntersecting ?? false),
      { root: el.parentElement, rootMargin: "100%" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    if (!near) {
      // Keeps its place in the scroll and gives the drawing's memory back.
      if (!el.style.height) el.style.height = `${Math.floor(width * A4)}px`;
      el.style.width = `${width}px`;
      el.width = 0;
      return;
    }
    let cancelled = false;
    let cancel: (() => void) | undefined;
    void (async () => {
      const page = await doc.getPage(number);
      if (cancelled) return;
      const ratio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
      const scale = width / page.getViewport({ scale: 1 }).width;
      const viewport = page.getViewport({ scale: scale * ratio });
      el.width = Math.floor(viewport.width);
      el.height = Math.floor(viewport.height);
      el.style.width = `${width}px`;
      el.style.height = `${Math.floor(viewport.height / ratio)}px`;
      const task = page.render({ canvas: el, viewport });
      cancel = () => task.cancel();
      await task.promise;
    })().catch(() => {
      // A cancelled render (zoom or unmount) rejects; the next render draws the page.
    });
    return () => {
      cancelled = true;
      cancel?.();
    };
  }, [doc, near, number, width]);

  return (
    <canvas ref={canvas} role="img" aria-label={label} className="shadow-sm shrink-0 bg-white" />
  );
}
