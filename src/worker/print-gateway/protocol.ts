/**
 * Zebra Weblink, the bits we need (ADR-071; Zebra app note "Creating a
 * Weblink endpoint"). The printer opens a WebSocket with the subprotocol
 * below and HTTP Basic credentials (serial and secret). Its first connection
 * is the main channel; we ask it to open the raw channel, a second
 * connection whose first message names the channel and the printer. ZPL and
 * status queries go over the raw channel, always as binary frames.
 */
import { type ClientIpHeader, clientIp as platformClientIp } from "@/platform/http";

export const WEBLINK_PROTOCOL = "v1.weblink.zebra.com";
export const RAW_CHANNEL = "v1.raw.zebra.com";
export const WEBLINK_PATH = "/weblink";
/** Printers send status only; anything larger is refused. */
export const MAX_FRAME_BYTES = 64 * 1024;

/** The command that opens the raw channel, as a binary frame. */
export const OPEN_RAW = Buffer.from(JSON.stringify({ open: RAW_CHANNEL }), "utf8");

/** `Authorization: Basic base64(serial:secret)`; null for anything else. */
export function basicCredentials(
  header: string | undefined,
): { serial: string; secret: string } | null {
  if (!header || header.length > 512) return null;
  const match = /^Basic ([A-Za-z0-9+/=]+)$/.exec(header);
  if (!match) return null;
  const text = Buffer.from(match[1]!, "base64").toString("utf8");
  const colon = text.indexOf(":");
  if (colon <= 0) return null;
  return { serial: text.slice(0, colon), secret: text.slice(colon + 1) };
}

/**
 * The client's address for the failed-login limiter: only the header named
 * by `CLIENT_IP_HEADER`, as in the app (docs/SECURITY.md section 7), so the
 * gateway must only be reachable through that proxy. Otherwise the socket's
 * own address.
 */
export function clientIp(
  headers: Record<string, string | string[] | undefined>,
  header: ClientIpHeader,
  socketAddress: string | undefined,
): string {
  const value = headers[header];
  const trusted =
    typeof value === "string"
      ? platformClientIp(new Headers({ [header]: value }), header)
      : undefined;
  return trusted ?? socketAddress ?? "unknown";
}

export type FirstMessage = { kind: "raw"; serial: string } | { kind: "main" };

/** The first message on a connection: the raw channel names itself; anything else is main. */
export function firstMessage(text: string): FirstMessage {
  try {
    const data = JSON.parse(text) as { channel_name?: unknown; unique_id?: unknown };
    if (data.channel_name === RAW_CHANNEL && typeof data.unique_id === "string") {
      return { kind: "raw", serial: data.unique_id };
    }
  } catch {
    // Not JSON: the main channel's discovery data or something we ignore.
  }
  return { kind: "main" };
}
