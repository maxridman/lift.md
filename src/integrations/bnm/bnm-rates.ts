/**
 * ExchangeRateFeed adapter for the National Bank of Moldova's daily official
 * rates (ADR-107): a public XML list, no key, read only, used only by the
 * worker. The host is pinned in code. Checked against the site 2026-12-26:
 * it also answers for weekends, with the rates that hold on that day.
 */
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";

import { roundDiv } from "@/platform/money";

import type { ExchangeRateFeed, OfficialRate } from "./types";

export const BNM_RATES = "https://www.bnm.md/en/official_exchange_rates";
const TIMEOUT_MS = 30_000;
/** The list is about 10 KB. */
const MAX_BYTES = 512 * 1024;

export class BnmError extends Error {}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseTagValue: false,
  processEntities: false,
  isArray: (name) => name === "Valute",
});

const listSchema = z.object({
  ValCurs: z.object({
    Date: z.string(),
    Valute: z
      .array(
        z.object({
          CharCode: z.string().regex(/^[A-Z]{3}$/),
          Nominal: z.string().regex(/^[1-9]\d{0,5}$/),
          Value: z.string().regex(/^\d{1,7}\.\d{1,6}$/),
        }),
      )
      .min(1)
      .max(200),
  }),
});

/** "12.0345" lei for 100 units to "0.120345" for one. */
function perUnit(value: string, nominal: string): string {
  const [whole, fraction = ""] = value.split(".");
  const e6 = roundDiv(BigInt(whole! + fraction.padEnd(6, "0")), BigInt(nominal));
  if (e6 <= 0n) throw new BnmError("a rate is zero");
  const digits = String(e6).padStart(7, "0");
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`;
}

async function readCapped(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new BnmError("response too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

function parseList(xml: string, day: string): OfficialRate[] {
  let json: unknown;
  try {
    json = parser.parse(xml);
  } catch {
    throw new BnmError("response is not XML");
  }
  const parsed = listSchema.safeParse(json);
  if (!parsed.success) throw new BnmError("response is not a list of rates");
  const { Date: date, Valute } = parsed.data.ValCurs;
  if (date !== day) throw new BnmError("the rates are of another day");
  return Valute.map((v) => ({ currency: v.CharCode, rate: perUnit(v.Value, v.Nominal) }));
}

export function createBnmRates(
  config: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {},
): ExchangeRateFeed {
  const fetchFn = config.fetch ?? globalThis.fetch;
  return {
    async ratesOf(day) {
      const theirDay = day.split("-").reverse().join(".");
      let response: Response;
      try {
        response = await fetchFn(`${BNM_RATES}?get_xml=1&date=${theirDay}`, {
          headers: { accept: "text/xml", "user-agent": "lift-crm/1 (exchange rates)" },
          redirect: "error",
          signal: AbortSignal.timeout(config.timeoutMs ?? TIMEOUT_MS),
        });
      } catch (error) {
        throw new BnmError(`request failed: ${(error as Error).name}`);
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new BnmError(`HTTP ${response.status}`);
      }
      return parseList(await readCapped(response), theirDay);
    },
  };
}
