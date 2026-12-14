import { cn } from "../lib/cn";
import { buttonVariants } from "../primitives/button";

export interface PdfFrameProps {
  /** Same-origin URL that serves the PDF inline (e.g. `/api/v1/files/{id}?view=1`). */
  src: string;
  /** Accessible name of the frame, e.g. the statement number. */
  title: string;
  /** Text of the link shown instead of the frame on phones. */
  openLabel: string;
  className?: string;
}

/**
 * A PDF shown in place with the browser's own viewer (zoom, print, save),
 * as tall as the screen. Phone browsers don't show PDFs in a frame, so phones get
 * a link that opens it instead. Not sandboxed: a sandboxed frame can't run
 * the browser's PDF viewer; the file is our own rendered document.
 */
export function PdfFrame({ src, title, openLabel, className }: PdfFrameProps) {
  return (
    <>
      <iframe
        title={title}
        src={src}
        referrerPolicy="no-referrer"
        className={cn(
          "hidden h-screen w-full rounded-md border border-border bg-white md:block",
          className,
        )}
      />
      <a
        href={src}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(buttonVariants({ variant: "secondary" }), "md:hidden")}
      >
        {openLabel}
      </a>
    </>
  );
}
