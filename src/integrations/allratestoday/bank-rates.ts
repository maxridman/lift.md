/**
 * BankRateFeed adapter (ADR-110): FinComBank's board for branch no. 3 through
 * AllRatesToday, a paid service that reads the bank's site every hour. Read
 * only, used only by the worker. The host, the country and the bank are pinned
 * in code; nothing of ours is sent but the key, which never enters an error.
 */
import { z } from "zod";

import { todayInChisinau } from "@/platform/dates";

import { readCapped } from "../read-capped";
import type { BankBoard, BankRateFeed } from "./types";

export const BANK_BOARD = "https://allratestoday.com/api/v1/bank-rates/md/fincombank";
const TIMEOUT_MS = 30_000;
/** A board is about 2 KB. */
const MAX_BYTES = 256 * 1024;
/** The board our contracts follow; the service would name another one here. */
const OUR_BRANCH = /branch no\.?\s*3(?!\d)/i;

export class BankRatesError extends Error {}

/** The service sends numbers; they become text at once. The currency module judges each rate. */
const rate = z.number().transform(String);

const boardSchema = z.object({
  bank: z.literal("fincombank"),
  quote_ccy: z.literal("MDL"),
  basis: z.string().regex(OUR_BRANCH),
  captured_at: z.iso.datetime({ offset: true }),
  snapshot_date: z.iso.date().nullish(),
  rates: z
    .array(z.object({ ccy: z.string().regex(/^[A-Z]{3}$/), buy: rate, sell: rate }))
    .min(1)
    .max(100),
});

function parseBoard(text: string): BankBoard {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BankRatesError("response is not JSON");
  }
  const parsed = boardSchema.safeParse(json);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path[0] ?? "body"))];
    throw new BankRatesError(`response is not our bank's board: ${fields.join(", ")}`);
  }
  const { rates, captured_at, snapshot_date } = parsed.data;
  if (new Set(rates.map((r) => r.ccy)).size !== rates.length) {
    throw new BankRatesError("a currency stands twice");
  }
  return {
    day: snapshot_date ?? todayInChisinau(new Date(captured_at)),
    rates: rates.map((r) => ({ currency: r.ccy, buy: r.buy, sell: r.sell })),
  };
}

export function createBankRates(config: {
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}): BankRateFeed {
  const fetchFn = config.fetch ?? globalThis.fetch;
  const read = async (url: string): Promise<BankBoard | null> => {
    let response: Response;
    try {
      response = await fetchFn(url, {
        headers: { accept: "application/json", authorization: `Bearer ${config.apiKey}` },
        redirect: "error",
        signal: AbortSignal.timeout(config.timeoutMs ?? TIMEOUT_MS),
      });
    } catch (error) {
      throw new BankRatesError(`request failed: ${(error as Error).name}`);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 404) return null;
      throw new BankRatesError(`HTTP ${response.status}`);
    }
    const tooLarge = () => new BankRatesError("response too large");
    return parseBoard(await readCapped(response, MAX_BYTES, tooLarge));
  };
  return {
    async latest() {
      const board = await read(BANK_BOARD);
      if (!board) throw new BankRatesError("HTTP 404");
      return board;
    },
    on: (day) => read(`${BANK_BOARD}?date=${day}`),
  };
}
