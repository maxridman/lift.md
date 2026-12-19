/**
 * TenderFeed adapter for MTender's public OCDS API (ADR-095): no key, read
 * only, used only by the worker. The host is pinned in code. MTender
 * sometimes answers 200 with an empty body or an error object (seen by the
 * Open Contracting Partnership), so those are retried like a 5xx.
 */
import { z } from "zod";

import type { ChangedPage, TenderFeed } from "./types";

export const MTENDER_API = "https://public.mtender.gov.md";
const PROCESS_ID = /^ocds-[a-z0-9]+-MD-\d+$/;
const MAX_BYTES = 20 * 1024 * 1024;
const RETRY_DELAYS_MS = [2_000, 10_000] as const;
const TIMEOUT_MS = 30_000;

export class MtenderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

// Past the last change MTender answers `{}` (checked 2026-12-19): no data means nothing new.
const changedPage = z.object({
  data: z
    .array(z.object({ ocid: z.string().regex(PROCESS_ID), date: z.string().min(1).max(64) }))
    .max(1000)
    .default([]),
  offset: z.string().min(1).max(64).nullish(),
});

export interface MtenderConfig {
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

/** Reads the body counting bytes as they arrive, so a chunked answer can't grow past the cap. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new MtenderError(`response too large (${length} bytes)`, false);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new MtenderError("response too large", false);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function readJson(response: Response): Promise<unknown> {
  const body = await readCapped(response, MAX_BYTES);
  if (!body.trim()) throw new MtenderError("empty response", true);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new MtenderError("response is not JSON", true);
  }
}

export function createMtenderFeed(config: MtenderConfig = {}): TenderFeed {
  const fetchFn = config.fetch ?? globalThis.fetch;
  const sleep = config.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const timeoutMs = config.timeoutMs ?? TIMEOUT_MS;

  async function once(path: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchFn(`${MTENDER_API}${path}`, {
        headers: { accept: "application/json", "user-agent": "lift-crm/1 (tenders)" },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new MtenderError(`request failed: ${(error as Error).name}`, true);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      const retryable = response.status >= 500 || response.status === 429;
      throw new MtenderError(`HTTP ${response.status}`, retryable);
    }
    return readJson(response);
  }

  async function get<T>(path: string, accept: (json: unknown) => T): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return accept(await once(path));
      } catch (error) {
        const retryable = error instanceof MtenderError && error.retryable;
        const delay = RETRY_DELAYS_MS[attempt];
        if (!retryable || delay === undefined) throw error;
        await sleep(delay);
      }
    }
  }

  return {
    source: "mtender",
    async listChanged(cursor: string): Promise<ChangedPage> {
      return get(`/tenders/?offset=${encodeURIComponent(cursor)}`, (json) => {
        const parsed = changedPage.safeParse(json);
        if (!parsed.success) throw new MtenderError("unexpected change feed", true);
        const ids = parsed.data.data.map((d) => ({ ocid: d.ocid, changedAt: d.date }));
        return { ids, next: ids.length > 0 ? (parsed.data.offset ?? cursor) : cursor };
      });
    },
    async getProcess(ocid: string): Promise<unknown> {
      if (!PROCESS_ID.test(ocid)) throw new MtenderError("not a process id", false);
      return get(`/tenders/${ocid}`, (json) => {
        if (typeof json !== "object" || json === null || !("records" in json)) {
          throw new MtenderError("not a record package", true);
        }
        return json;
      });
    },
  };
}
