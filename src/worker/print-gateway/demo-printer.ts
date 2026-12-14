import { WebSocket } from "ws";

import { type DemoState, hostStatusReply } from "@/modules/printing";
import type { Logger } from "@/platform/logger";

import { MAX_FRAME_BYTES, RAW_CHANNEL, WEBLINK_PROTOCOL } from "./protocol";

/**
 * A simulated Zebra ZD421t (ADR-072, demo). It logs in to our own gateway
 * over loopback exactly as a real printer does (Basic auth, Weblink main
 * channel, raw channel), "prints" each job for a moment, and answers `~HQES`
 * with the state an admin picked on the Printers page (ready, paper out,
 * ribbon out, head open). "Offline" stops it altogether.
 */
export interface DemoPrinterOptions {
  url: string;
  serial: string;
  secret: string;
  /** What to pretend right now; null stops answering. */
  state: () => Promise<DemoState | null>;
  log: Logger;
  /** How long one label takes to "print". */
  msPerLabel?: number;
}

export interface DemoPrinter {
  stop(): void;
  readonly stopped: boolean;
}

const MAX_PRINT_MS = 5_000;

export function startDemoPrinter(options: DemoPrinterOptions): DemoPrinter {
  const headers = {
    Authorization: `Basic ${Buffer.from(`${options.serial}:${options.secret}`).toString("base64")}`,
  };
  const connect = () =>
    new WebSocket(options.url, WEBLINK_PROTOCOL, { headers, maxPayload: MAX_FRAME_BYTES * 32 });
  const msPerLabel = options.msPerLabel ?? 400;
  let stopped = false;
  let raw: WebSocket | null = null;
  /** When the labels sent so far will have come out. */
  let busyUntil = 0;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    raw?.close(1000, "demo printer off");
    main.close(1000, "demo printer off");
  };

  const answer = async (socket: WebSocket) => {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, busyUntil - Date.now())));
    const state = await options.state();
    if (!state || state === "offline" || socket.readyState !== WebSocket.OPEN) return;
    socket.send(Buffer.from(hostStatusReply(state), "utf8"), { binary: true });
  };

  const openRaw = () => {
    const socket = connect();
    raw = socket;
    socket.on("open", () =>
      socket.send(
        JSON.stringify({ channel_name: RAW_CHANNEL, unique_id: options.serial, channel_id: "1" }),
      ),
    );
    socket.on("message", (data: Buffer) => {
      const text = data.toString("utf8");
      const labels = text.split("^XZ").length - 1;
      if (labels > 0) {
        busyUntil = Math.max(busyUntil, Date.now()) + Math.min(MAX_PRINT_MS, labels * msPerLabel);
      }
      if (text.includes("~HQES")) {
        answer(socket).catch((error: unknown) =>
          options.log.warn({ err: error }, "demo printer status failed"),
        );
      }
    });
    // Like a real printer: a closed raw channel waits for the gateway to ask for a new one.
    socket.on("close", () => {
      if (raw === socket) raw = null;
    });
    socket.on("error", (error) => options.log.warn({ err: error }, "demo printer raw channel"));
  };

  const main = connect();
  main.on("open", () =>
    main.send(
      JSON.stringify({ discovery_b64: Buffer.from("lift.md demo ZD421t").toString("base64") }),
    ),
  );
  main.on("message", (data: Buffer) => {
    if (raw) return;
    try {
      const command = JSON.parse(data.toString("utf8")) as { open?: unknown };
      if (command.open === RAW_CHANNEL) openRaw();
    } catch {
      // Not a command we know.
    }
  });
  main.on("close", stop);
  main.on("error", (error) => options.log.warn({ err: error }, "demo printer main channel"));

  return {
    stop,
    get stopped() {
      return stopped;
    },
  };
}
