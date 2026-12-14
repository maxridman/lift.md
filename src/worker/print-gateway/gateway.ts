import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import { WebSocket, WebSocketServer } from "ws";

import {
  authenticatePrinter,
  claimPrintJob,
  demoPrinterState,
  finishPrintJob,
  type HostStatus,
  listDemoPrinters,
  parseHostStatus,
  type PrinterKind,
  recordPrinterStatus,
  sweepPrintJobs,
} from "@/modules/printing";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import type { Logger } from "@/platform/logger";

import { type DemoPrinter, startDemoPrinter } from "./demo-printer";
import {
  basicCredentials,
  clientIp,
  firstMessage,
  MAX_FRAME_BYTES,
  OPEN_RAW,
  WEBLINK_PATH,
  WEBLINK_PROTOCOL,
} from "./protocol";

/**
 * The print gateway (ADR-071), inside the worker. Zebra printers connect to
 * it over Weblink; it sends them the jobs the app queued and records how
 * they ended. Each enabled demo printer is a simulated Zebra that connects
 * to this same gateway over loopback.
 *
 * One job per printer at a time: the ZPL, then `~HQES`. A ready answer ends
 * the job `done`, an error answer `failed`; no answer leaves it to the
 * lease, which ends it `unknown`. Jobs are never resent.
 */
export interface GatewayOptions {
  db: Db;
  port: number;
  host?: string;
  log: Logger;
  /** Derives the demo printers' logins; without it no demo printer runs. */
  demoKey?: string;
  tickMs?: number;
  statusTimeoutMs?: number;
  /** How long a new connection may stay silent before it counts as the main channel. */
  helloMs?: number;
  /** An idle printer is asked for its status this often. */
  statusEveryMs?: number;
}

export interface PrintGateway {
  port: number;
  /** Printers with an open raw channel (tests). */
  connected(): string[];
  close(): Promise<void>;
}

interface Link {
  printerId: string;
  kind: PrinterKind;
  main: WebSocket;
  raw: WebSocket | null;
  busy: boolean;
  inbox: string;
  waiter: ((status: HostStatus | null) => void) | null;
  lastStatusAt: number;
}

const HQES = Buffer.from("~HQES\r\n", "utf8");
const FAILURE_LIMIT = 20;
const FAILURE_WINDOW_MS = 5 * 60_000;
const DEMO_EVERY_TICKS = 3;
const SWEEP_EVERY_TICKS = 5;

const actor = () =>
  systemActor("worker:print-gateway", ["printing.printers.manage", "register.qr.manage"], {
    requestId: newId(),
  });

/** Failed logins per address: 20 in 5 minutes, then 429 until the window ends. */
function failureLimiter() {
  const seen = new Map<string, { count: number; resetAt: number }>();
  return {
    blocked(ip: string) {
      const entry = seen.get(ip);
      return entry !== undefined && entry.resetAt > Date.now() && entry.count >= FAILURE_LIMIT;
    },
    fail(ip: string) {
      const now = Date.now();
      if (seen.size > 1_000) {
        for (const [key, value] of seen) if (value.resetAt <= now) seen.delete(key);
      }
      const entry = seen.get(ip);
      if (!entry || entry.resetAt <= now)
        seen.set(ip, { count: 1, resetAt: now + FAILURE_WINDOW_MS });
      else entry.count += 1;
    },
  };
}

function refuse(socket: Duplex, status: 400 | 404 | 429, text: string) {
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** The Basic-auth challenge: the printer retries with its serial and secret. */
function challenge(socket: Duplex) {
  socket.end(
    'HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="lift.md printers"\r\n' +
      "Connection: close\r\nContent-Length: 0\r\n\r\n",
  );
}

export async function startPrintGateway(options: GatewayOptions): Promise<PrintGateway> {
  const { db, log } = options;
  const tickMs = options.tickMs ?? 2_000;
  const statusTimeoutMs = options.statusTimeoutMs ?? 10_000;
  const helloMs = options.helloMs ?? 3_000;
  const statusEveryMs = options.statusEveryMs ?? 30_000;
  const links = new Map<string, Link>();
  const demos = new Map<string, DemoPrinter>();
  const limiter = failureLimiter();

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_FRAME_BYTES,
    handleProtocols: (protocols) => (protocols.has(WEBLINK_PROTOCOL) ? WEBLINK_PROTOCOL : false),
  });
  const server = createServer((req, res) => {
    const healthy = req.url === "/health";
    res.writeHead(healthy ? 200 : 404, {
      "Content-Type": "text/plain",
      "Cache-Control": "no-store",
    });
    res.end(healthy ? "ok" : "");
  });

  const report = (printerId: string, status: HostStatus | null) => {
    const value = status === null ? "offline" : status.ready ? "online" : "error";
    recordPrinterStatus(db, actor(), {
      printerId,
      status: value,
      detail: status && !status.ready ? status.errors.join(",") || "printer_error" : null,
    }).catch((error: unknown) => log.error({ err: error, printerId }, "printer status not saved"));
  };

  const onRawData = (link: Link, data: Buffer) => {
    link.inbox = (link.inbox + data.toString("utf8")).slice(-8_192);
    const status = parseHostStatus(link.inbox);
    if (!status) return;
    link.inbox = "";
    link.lastStatusAt = Date.now();
    const waiter = link.waiter;
    link.waiter = null;
    if (waiter) waiter(status);
    else report(link.printerId, status);
  };

  const askStatus = (link: Link): Promise<HostStatus | null> =>
    new Promise((resolve) => {
      const raw = link.raw;
      if (!raw || raw.readyState !== WebSocket.OPEN) return resolve(null);
      const timer = setTimeout(() => {
        link.waiter = null;
        resolve(null);
      }, statusTimeoutMs);
      link.waiter = (status) => {
        clearTimeout(timer);
        resolve(status);
      };
      raw.send(HQES, { binary: true });
    });

  const send = (socket: WebSocket, bytes: Buffer) =>
    new Promise<void>((resolve, reject) =>
      socket.send(bytes, { binary: true }, (error) => (error ? reject(error) : resolve())),
    );

  const sendJob = async (link: Link, job: { id: string; payload: string }) => {
    link.busy = true;
    try {
      if (!link.raw) return;
      await send(link.raw, Buffer.from(job.payload, "utf8"));
      const status = await askStatus(link);
      // No answer: the lease ends the job `unknown`; we can't tell whether it printed.
      if (!status)
        return log.warn({ jobId: job.id, printerId: link.printerId }, "print job unanswered");
      const outcome = status.ready
        ? ({ ok: true } as const)
        : ({ ok: false, error: status.errors[0] ?? "printer_error" } as const);
      await finishPrintJob(db, actor(), { jobId: job.id, outcome });
      report(link.printerId, status);
      log.info({ jobId: job.id, printerId: link.printerId, ok: outcome.ok }, "print job ended");
    } catch (error) {
      log.error({ err: error, jobId: job.id }, "print job send failed");
    } finally {
      link.busy = false;
    }
  };

  const refreshStatus = async (link: Link) => {
    link.busy = true;
    try {
      const status = await askStatus(link);
      if (status) report(link.printerId, status);
    } finally {
      link.busy = false;
    }
  };

  const closeLink = (link: Link, reason: string) => {
    link.raw?.close(1000, reason);
    link.main.close(1000, reason);
  };

  const attachMain = (printerId: string, kind: PrinterKind, ws: WebSocket) => {
    const old = links.get(printerId);
    // The newest login wins: after a Wi-Fi drop the old socket can stay half-open.
    if (old) closeLink(old, "replaced");
    const link: Link = {
      printerId,
      kind,
      main: ws,
      raw: null,
      busy: false,
      inbox: "",
      waiter: null,
      lastStatusAt: 0,
    };
    links.set(printerId, link);
    ws.on("close", () => {
      if (links.get(printerId) !== link) return;
      links.delete(printerId);
      link.raw?.close(1000, "main channel closed");
      link.waiter?.(null);
      report(printerId, null);
    });
    ws.send(OPEN_RAW, { binary: true });
  };

  const attachRaw = (printerId: string, ws: WebSocket) => {
    const link = links.get(printerId);
    if (!link) return ws.close(1008, "no main channel");
    if (link.raw && link.raw !== ws) link.raw.close(1000, "replaced");
    link.raw = ws;
    link.lastStatusAt = 0;
    ws.on("message", (data: Buffer) => onRawData(link, data));
    ws.on("close", () => {
      if (link.raw !== ws) return;
      link.raw = null;
      link.waiter?.(null);
      link.waiter = null;
    });
  };

  const accept = (ws: WebSocket, printer: { id: string; kind: PrinterKind }, serial: string) => {
    ws.on("error", (error) =>
      log.warn({ err: error, printerId: printer.id }, "printer socket error"),
    );
    let decided = false;
    const decide = (data: Buffer | null) => {
      if (decided) return;
      decided = true;
      clearTimeout(timer);
      const first = data ? firstMessage(data.toString("utf8")) : ({ kind: "main" } as const);
      if (first.kind === "raw") {
        if (first.serial.toUpperCase() !== serial) return ws.close(1008, "wrong printer");
        return attachRaw(printer.id, ws);
      }
      attachMain(printer.id, printer.kind, ws);
    };
    const timer = setTimeout(() => decide(null), helloMs);
    ws.once("message", (data: Buffer) => decide(data));
  };

  const onUpgrade = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const ip = clientIp(req.headers, req.socket.remoteAddress);
    const path = new URL(req.url ?? "/", "http://gateway").pathname;
    if (path !== WEBLINK_PATH) return refuse(socket, 404, "Not Found");
    const offered = String(req.headers["sec-websocket-protocol"] ?? "")
      .split(",")
      .map((p) => p.trim());
    if (!offered.includes(WEBLINK_PROTOCOL)) return refuse(socket, 400, "Bad Request");
    if (limiter.blocked(ip)) return refuse(socket, 429, "Too Many Requests");
    const credentials = basicCredentials(req.headers.authorization);
    if (!credentials) return challenge(socket);
    const printer = await authenticatePrinter(db, actor(), credentials);
    if (!printer) {
      limiter.fail(ip);
      log.warn({ ip, serial: credentials.serial.slice(0, 40) }, "printer login refused");
      return challenge(socket);
    }
    wss.handleUpgrade(req, socket, head, (ws) =>
      accept(ws, printer, credentials.serial.toUpperCase()),
    );
  };

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on("error", () => socket.destroy());
    onUpgrade(req, socket, head).catch((error: unknown) => {
      log.error({ err: error }, "printer upgrade failed");
      socket.destroy();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host ?? "0.0.0.0", () => resolve());
  });
  const port = (server.address() as AddressInfo).port;

  const reconcileDemos = async () => {
    const wanted = new Map(
      (await listDemoPrinters(db, actor(), { demoKey: options.demoKey }))
        .filter((d) => d.state !== "offline")
        .map((d) => [d.id, d]),
    );
    for (const [id, demo] of demos) {
      if (!wanted.has(id) || demo.stopped) {
        demo.stop();
        demos.delete(id);
      }
    }
    for (const demo of wanted.values()) {
      if (demos.has(demo.id)) continue;
      demos.set(
        demo.id,
        startDemoPrinter({
          url: `ws://127.0.0.1:${port}${WEBLINK_PATH}`,
          serial: demo.serial,
          secret: demo.secret,
          state: () => demoPrinterState(db, actor(), demo.id),
          log,
        }),
      );
    }
  };

  let ticks = 0;
  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    ticks += 1;
    try {
      if (options.demoKey && ticks % DEMO_EVERY_TICKS === 1) await reconcileDemos();
      for (;;) {
        const ready = [...links.values()].filter((l) => l.raw && !l.busy);
        const job = await claimPrintJob(
          db,
          actor(),
          ready.map((l) => l.printerId),
        );
        if (!job) break;
        const link = links.get(job.printerId);
        if (!link) break;
        void sendJob(link, job);
      }
      const now = Date.now();
      for (const link of links.values()) {
        if (link.raw && !link.busy && now - link.lastStatusAt > statusEveryMs) {
          void refreshStatus(link);
        }
      }
      if (ticks % SWEEP_EVERY_TICKS === 0) {
        const swept = await sweepPrintJobs(db, actor());
        if (swept.unknown || swept.failed) log.warn(swept, "print jobs swept");
      }
    } catch (error) {
      log.error({ err: error }, "print gateway tick failed");
    } finally {
      ticking = false;
    }
  };
  const timer = setInterval(() => void tick(), tickMs);
  void tick();
  log.info({ port }, "print gateway listening");

  return {
    port,
    connected: () => [...links.values()].filter((l) => l.raw).map((l) => l.printerId),
    close: async () => {
      clearInterval(timer);
      for (const demo of demos.values()) demo.stop();
      for (const link of links.values()) closeLink(link, "gateway stopping");
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
