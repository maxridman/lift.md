/**
 * RegisterSource adapter for the ASP open-data page (ADR-046). Only HTTPS
 * links on allowed hosts are followed (SSRF guard), redirects are checked
 * one by one, the page and the file are size-capped, and the download is
 * hashed while it streams to disk. Used only by the worker.
 */
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

import type { RegisterFileInfo, RegisterSource } from "./types";

export interface AspSourceConfig {
  pageUrl: string;
  allowedHosts: readonly string[];
  maxPageBytes?: number;
  maxFileBytes?: number;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

const MAX_REDIRECTS = 3;
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
/** What the file may be served as; anything else (an HTML error page) is refused. */
const FILE_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
]);

/** Frees the connection of a response whose body is not read. */
async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

export class AspSourceError extends Error {}

function checkUrl(raw: string, base: string | undefined, allowed: readonly string[]): URL {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new AspSourceError("invalid url");
  }
  if (url.protocol !== "https:") throw new AspSourceError("only https is allowed");
  if (url.username || url.password || url.port)
    throw new AspSourceError("url has credentials or a port");
  if (!allowed.includes(url.hostname))
    throw new AspSourceError(`host not allowed: ${url.hostname}`);
  return url;
}

/** Links to .xlsx files in a page, resolved and checked, in page order. */
export function findXlsxLinks(html: string, pageUrl: string, allowed: readonly string[]): URL[] {
  const links: URL[] = [];
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+?\.xlsx(?:\?[^"']*)?)["']/gi)) {
    try {
      const url = checkUrl(m[1]!.replaceAll("&amp;", "&"), pageUrl, allowed);
      if (!links.some((l) => l.href === url.href)) links.push(url);
    } catch {
      // a link to another host or scheme is ignored, never followed
    }
  }
  return links;
}

/** Picks the company file: a link naming "company" first, else the only link. */
export function pickCompanyLink(links: readonly URL[]): URL {
  const named = links.filter((l) => /company/i.test(decodeURIComponent(l.pathname)));
  if (named.length > 0) return named[0]!;
  if (links.length === 1) return links[0]!;
  throw new AspSourceError(`no company file link found (${links.length} xlsx links)`);
}

export function createAspRegisterSource(config: AspSourceConfig): RegisterSource {
  const doFetch = config.fetch ?? globalThis.fetch;
  const maxPage = config.maxPageBytes ?? 2_000_000;
  const maxFile = config.maxFileBytes ?? 200_000_000;
  const timeout = config.timeoutMs ?? 120_000;
  checkUrl(config.pageUrl, undefined, config.allowedHosts);

  async function request(url: URL, method: "GET" | "HEAD"): Promise<Response> {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await doFetch(current, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(timeout),
        headers: { "user-agent": "lift-platform/1.0 (register sync)" },
      });
      if (response.status >= 300 && response.status < 400) {
        await discard(response);
        const location = response.headers.get("location");
        if (!location)
          throw new AspSourceError(`redirect without location from ${current.hostname}`);
        current = checkUrl(location, current.href, config.allowedHosts);
        continue;
      }
      if (!response.ok) {
        await discard(response);
        throw new AspSourceError(`${method} ${current.pathname} returned ${response.status}`);
      }
      return response;
    }
    throw new AspSourceError("too many redirects");
  }

  async function readCapped(response: Response, cap: number): Promise<Buffer> {
    const reader = response.body?.getReader();
    if (!reader) return Buffer.alloc(0);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > cap) {
        await reader.cancel();
        throw new AspSourceError("page too large");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  }

  return {
    async latest(): Promise<RegisterFileInfo> {
      const pageUrl = new URL(config.pageUrl);
      const page = await request(pageUrl, "GET");
      const html = (await readCapped(page, maxPage)).toString("utf8");
      const link = pickCompanyLink(findXlsxLinks(html, pageUrl.href, config.allowedHosts));
      const head = await request(link, "HEAD");
      await discard(head);
      const length = Number(head.headers.get("content-length"));
      return {
        url: link.href,
        etag: head.headers.get("etag"),
        lastModified: head.headers.get("last-modified"),
        contentLength: Number.isFinite(length) && length > 0 ? length : null,
      };
    },

    async download(info, toPath, onBytes) {
      const url = checkUrl(info.url, undefined, config.allowedHosts);
      if (info.contentLength !== null && info.contentLength > maxFile)
        throw new AspSourceError("file too large");
      const response = await request(url, "GET");
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!FILE_TYPES.has(type)) {
        await discard(response);
        throw new AspSourceError(`unexpected content type: ${type || "none"}`);
      }
      if (!response.body) throw new AspSourceError("empty download");
      const hash = createHash("sha256");
      let bytes = 0;
      let magic = Buffer.alloc(0);
      const check = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          bytes += chunk.byteLength;
          if (bytes > maxFile) {
            done(new AspSourceError("file too large"));
            return;
          }
          if (magic.length < 4) magic = Buffer.concat([magic, chunk]).subarray(0, 4);
          hash.update(chunk);
          onBytes?.(bytes);
          done(null, chunk);
        },
      });
      // pipeline cancels the download and rejects on any error, a write error included.
      await pipeline(
        Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>),
        check,
        createWriteStream(toPath, { flags: "wx", mode: 0o600 }),
      );
      // Every .xlsx is a zip: refuse anything else before it is parsed.
      if (!magic.equals(ZIP_MAGIC)) throw new AspSourceError("download is not an xlsx file");
      return { sha256: hash.digest("hex"), bytes };
    },
  };
}
