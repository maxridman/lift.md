"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import { cn } from "../lib/cn";

export interface SafeHtmlFrameProps {
  /** HTML already sanitized on the server (remote images as `data-remote-src`). */
  html: string;
  /** Accessible name of the frame, e.g. the message subject. */
  title: string;
  /** Load remote images (after the user's "Show Images"). */
  showImages?: boolean;
  className?: string;
}

const BASE_CSS =
  "html,body{margin:0;padding:0;background:#fff;color:#111;}" +
  "body{padding:12px;font:14px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;" +
  "overflow-wrap:anywhere;}img{max-width:100%;height:auto;}table{max-width:100%;}" +
  "a{color:#1f4fb8;}blockquote{margin:0 0 0 8px;padding-left:8px;border-left:2px solid #ccc;}";

/** True when the sanitized HTML holds remote images that "Show Images" would load. */
export function hasRemoteImages(html: string): boolean {
  return html.includes("data-remote-src=");
}

/**
 * Shows email HTML in a sandboxed frame (ADR-065), the second wall after
 * server-side sanitizing: no scripts (no `allow-scripts`, and a CSP that
 * allows none), no forms, links open in a new tab, and nothing is loaded
 * from the network unless `showImages` is set. The frame sizes itself to its
 * content; it is not scriptable, so same-origin only lets the page measure it.
 */
export function SafeHtmlFrame({ html, title, showImages = false, className }: SafeHtmlFrameProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const doc = useMemo(() => {
    const body = showImages ? html.replace(/\sdata-remote-src="/g, ' src="') : html;
    const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${showImages ? " https:" : ""}; font-src data:`;
    return (
      `<!doctype html><html><head><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
      `<meta name="referrer" content="no-referrer"><base target="_blank">` +
      `<style>${BASE_CSS}</style></head><body>${body}</body></html>`
    );
  }, [html, showImages]);

  const measure = useCallback(() => {
    const d = ref.current?.contentDocument;
    if (d) setHeight(Math.min(Math.max(d.documentElement.scrollHeight, 60), 20000));
  }, []);

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={doc}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      onLoad={measure}
      style={{ height }}
      className={cn("w-full rounded-md border border-border bg-white", className)}
    />
  );
}
