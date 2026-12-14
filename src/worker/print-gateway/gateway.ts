import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import { WebSocket, WebSocketServer } from "ws";

import {
  authenticatePrinter,
  type ClaimedJob,
  claimPrintJob,
  demoPrinterState,
  finishPrintJob,
  type HostStatus,
  listDemoPrinters,
  parseHostStatus,
  type PrinterKind,
  recordPrinterStatus,
  releasePrintJob,
  SENDING_LEASE_MS,
  staleLogins,
  sweepPrintJobs,
} from "@/modules/printing";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import type { ClientIpHeader } from "@/platform/http";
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
 * The print gateway (ADR-072), inside the worker. Zebra printers connect to
 * it over Weblink; it sends them the jobs the app queued and records how
 * they ended. Each enabled demo printer is a simulated Zebra that connects
 * to this same gateway over loopback.
 *
 * One job per printer at a time: the ZPL, then `~HQES`. A ready answer ends
 * the job `done` (the printer took it), an error answer `failed`; no answer
 * leaves it to the lease, which ends it `unknown`, and the raw channel is
 * opened again so a late answer can't end the next job. Jobs are never
 * resent; a job claimed but never written goes back to the queue.
 */
export interface GatewayOptions {
  db: Db;
  port: number;
  host?: string;
  log: Logger;
  /** The one header the proxy in front sets with the client's address (CLIENT_IP_HEADER). */
  ipHeader: ClientIpHeader;
  /** Derives the demo printers' logins; without it no demo printer runs. */
  demoKey?: string;
  tickMs?: number;
  statusTimeoutMs?: number;
  /** How long a new connection may stay silent before it counts as the main channel. */
  helloMs?: number;
  /** An idle printer is asked for its status this often. */
  statusEveryMs?: number;
  /** Main channels are pinged this often; one missed pong closes the link. */
  pingMs?: number;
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
  /** The secret hash at login: a new secret cuts the link off. */
  stamp: string;
  main: WebSocket;
  raw: WebSocket | null;
  busy: boolean;
  inbox: string;
  waiter: ((status: HostStatus | null) => void) | null;
  lastStatusAt: number;
  alive: boolean;
  reopen: NodeJS.Timeout | null;
}

const HQES = Buffer.from("~HQES\r\n", "utf8");
const FAILURE_LIMIT = 20;
const FAILURE_WINDOW_MS = 5 * 60_000;
const LIMITER_MAX_KEYS = 10_000;
const DEMO_EVERY_TICKS = 3;
const LOGIN_CHECK_EVERY_TICKS = 3;
const SWEEP_EVERY_TICKS = 5;
const REOPEN_RAW_MS = 1_000;
/** Extra status wait per label: a long job takes the printer longer to parse. */
const STATUS_MS_PER_LABEL = 50;
const MAX_CONNECTIONS = 200;
const UPGRADE_TIMEOUT_MS = 10_000;

const actor = () =>
  systemActor("worker:print-gateway", ["printing.printers.manage", "register.qr.manage"], {
    requestId: newId(),
  });

/**
 * Failed logins per address: 20 in 5 minutes, then 429 until the window
 * ends. A login counts as soon as it starts, so a burst of parallel attempts
 * can't slip past the limit while the database answers; a good login gives
 * its count back. The table is capped and swept on a timer.
 */
function failureLimiter() {
  const seen = new Map<string, { count: number; resetAt: number }>();
  return {
    /** Counts an attempt; false when the address is over the limit. */
    attempt(ip: string): boolean {
      const now = Date.now();
      const entry = seen.get(ip);
      if (entry && entry.resetAt > now) {
        if (entry.count >= FAILURE_LIMIT) return false;
        entry.count += 1;
        return true;
      }
      if (seen.size >= LIMITER_MAX_KEYS) seen.delete(seen.keys().next().value!);
      seen.set(ip, { count: 1, resetAt: now + FAILURE_WINDOW_MS });
      return true;
    },
    succeeded(ip: string) {
      const entry = seen.get(ip);
      if (entry && entry.count > 0) entry.count -= 1;
    },
    /** True when this failure is the one that reaches the limit (worth one warning). */
    reachedLimit(ip: string) {
      return seen.get(ip)?.count === FAILURE_LIMIT;
    },
    sweep() {
      const now = Date.now();
      for (const [key, value] of seen) if (value.resetAt <= now) seen.delete(key);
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
  const pingMs = options.pingMs ?? 30_000;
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
  server.maxConnections = MAX_CONNECTIONS;
  server.headersTimeout = UPGRADE_TIMEOUT_MS;
  server.requestTimeout = UPGRADE_TIMEOUT_MS;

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

  /**
   * Asks `~HQES` and waits for the answer. Answers carry no request id, so
   * after a timeout the raw channel is closed and opened again: a late
   * answer must not end the next job.
   */
  const askStatus = (link: Link, timeoutMs = statusTimeoutMs): Promise<HostStatus | null> =>
    new Promise((resolve) => {
      const raw = link.raw;
      if (!raw || raw.readyState !== WebSocket.OPEN) return resolve(null);
      const timer = setTimeout(() => {
        link.waiter = null;
        raw.close(1000, "no status answer");
        resolve(null);
      }, timeoutMs);
      link.waiter = (status) => {
        clearTimeout(timer);
        resolve(status);
      };
      try {
        raw.send(HQES, { binary: true });
      } catch {
        clearTimeout(timer);
        link.waiter = null;
        resolve(null);
      }
    });

  const send = (socket: WebSocket, bytes: Buffer) =>
    new Promise<void>((resolve, reject) =>
      socket.send(bytes, { binary: true }, (error) => (error ? reject(error) : resolve())),
    );

  /** Puts a claimed job back when nothing of it reached a printer. */
  const release = (jobId: string) =>
    releasePrintJob(db, actor(), { jobId }).catch((error: unknown) =>
      log.error({ err: error, jobId }, "print job not released"),
    );

  const sendJob = async (link: Link, job: ClaimedJob) => {
    link.busy = true;
    try {
      const raw = link.raw;
      if (!raw || raw.readyState !== WebSocket.OPEN) return void (await release(job.id));
      await send(raw, Buffer.from(job.payload, "utf8"));
      const waitMs = Math.min(
        statusTimeoutMs + job.labelCount * STATUS_MS_PER_LABEL,
        SENDING_LEASE_MS - 5_000,
      );
      const status = await askStatus(link, waitMs);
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
    } catch (error) {
      log.error({ err: error, printerId: link.printerId }, "printer status check failed");
    } finally {
      link.busy = false;
    }
  };

  const closeLink = (link: Link, reason: string) => {
    if (link.reopen) clearTimeout(link.reopen);
    link.reopen = null;
    link.raw?.close(1000, reason);
    link.main.close(1000, reason);
  };

  /** Asks the printer for a new raw channel while its main channel lives. */
  const reopenRaw = (link: Link) => {
    if (link.reopen || links.get(link.printerId) !== link) return;
    link.reopen = setTimeout(() => {
      link.reopen = null;
      if (links.get(link.printerId) !== link || link.raw) return;
      if (link.main.readyState === WebSocket.OPEN) link.main.send(OPEN_RAW, { binary: true });
    }, REOPEN_RAW_MS);
  };

  const attachMain = (printer: { id: string; kind: PrinterKind; stamp: string }, ws: WebSocket) => {
    const printerId = printer.id;
    const old = links.get(printerId);
    // The newest login wins: after a Wi-Fi drop the old socket can stay half-open.
    if (old) closeLink(old, "replaced");
    const link: Link = {
      printerId,
      kind: printer.kind,
      stamp: printer.stamp,
      main: ws,
      raw: null,
      busy: false,
      inbox: "",
      waiter: null,
      lastStatusAt: 0,
      alive: true,
      reopen: null,
    };
    links.set(printerId, link);
    ws.on("pong", () => {
      link.alive = true;
    });
    ws.on("close", () => {
      if (link.reopen) clearTimeout(link.reopen);
      link.reopen = null;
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
    link.inbox = "";
    link.lastStatusAt = 0;
    ws.on("message", (data: Buffer) => {
      if (link.raw === ws) onRawData(link, data);
    });
    ws.on("close", () => {
      if (link.raw !== ws) return;
      link.raw = null;
      link.inbox = "";
      const waiter = link.waiter;
      link.waiter = null;
      waiter?.(null);
      if (link.main.readyState === WebSocket.OPEN) reopenRaw(link);
    });
  };

  const accept = (
    ws: WebSocket,
    printer: { id: string; kind: PrinterKind; stamp: string },
    serial: string,
  ) => {
    ws.on("error", (error) =>
      log.warn({ err: error, printerId: printer.id }, "printer socket error"),
    );
    let decided = false;
    const decide = (data: Buffer | null) => {
      if (decided) return;
      decided = true;
      clearTimeout(timer);
      // A socket that died before saying hello must not replace a live link.
      if (ws.readyState !== WebSocket.OPEN) return;
      const first = data ? firstMessage(data.toString("utf8")) : ({ kind: "main" } as const);
      if (first.kind === "raw") {
        if (first.serial.toUpperCase() !== serial) return ws.close(1008, "wrong printer");
        return attachRaw(printer.id, ws);
      }
      attachMain(printer, ws);
    };
    const timer = setTimeout(() => decide(null), helloMs);
    ws.once("message", (data: Buffer) => decide(data));
    ws.once("close", () => {
      decided = true;
      clearTimeout(timer);
    });
  };

  const onUpgrade = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const ip = clientIp(req.headers, options.ipHeader, req.socket.remoteAddress);
    const path = new URL(req.url ?? "/", "http://gateway").pathname;
    if (path !== WEBLINK_PATH) return refuse(socket, 404, "Not Found");
    const offered = String(req.headers["sec-websocket-protocol"] ?? "")
      .split(",")
      .map((p) => p.trim());
    if (!offered.includes(WEBLINK_PROTOCOL)) return refuse(socket, 400, "Bad Request");
    const credentials = basicCredentials(req.headers.authorization);
    if (!credentials) return challenge(socket);
    if (!limiter.attempt(ip)) return refuse(socket, 429, "Too Many Requests");
    const printer = await authenticatePrinter(db, actor(), credentials);
    if (!printer) {
      const serial = credentials.serial.slice(0, 40);
      // One warning when an address reaches the limit; the rest at debug, so failures can't flood the log.
      if (limiter.reachedLimit(ip))
        log.warn({ ip, serial }, "printer logins blocked for 5 minutes");
      else log.debug({ ip, serial }, "printer login refused");
      return challenge(socket);
    }
    limiter.succeeded(ip);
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
    server.listen(options.port, options.host ?? "0.0.0.0", () => {
      server.off("error", reject);
      resolve();
    });
  });
  server.on("error", (error) => log.error({ err: error }, "print gateway server error"));
  const port = (server.address() as AddressInfo).port;
  let closed = false;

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
      if (closed || demos.has(demo.id)) continue;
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

  /** Cuts off printers that were disabled or given a new secret while connected. */
  const dropStaleLogins = async () => {
    const live = [...links.values()];
    if (live.length === 0) return;
    const stale = new Set(await staleLogins(db, actor(), live));
    for (const link of live) {
      if (stale.has(link.printerId) && links.get(link.printerId) === link) {
        log.info({ printerId: link.printerId }, "printer login revoked");
        closeLink(link, "login revoked");
      }
    }
  };

  const heartbeat = () => {
    for (const link of links.values()) {
      if (!link.alive) {
        link.main.terminate();
        continue;
      }
      link.alive = false;
      link.main.ping();
    }
  };

  const claimAndSend = async () => {
    for (;;) {
      const ready = [...links.values()].filter((l) => l.raw && !l.busy);
      const job = await claimPrintJob(
        db,
        actor(),
        ready.map((l) => l.printerId),
      );
      if (!job) return;
      const link = links.get(job.printerId);
      if (!link || link.busy || closed) {
        await release(job.id);
        return;
      }
      void sendJob(link, job);
    }
  };

  /** Runs one step of the tick; a failure is logged and the other steps still run. */
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      log.error({ err: error, step: name }, "print gateway tick failed");
    }
  };

  let ticks = 0;
  let current: Promise<void> | null = null;
  const tick = async () => {
    ticks += 1;
    if (options.demoKey && ticks % DEMO_EVERY_TICKS === 1) await step("demos", reconcileDemos);
    if (ticks % LOGIN_CHECK_EVERY_TICKS === 0) await step("logins", dropStaleLogins);
    if (!closed) await step("claim", claimAndSend);
    const now = Date.now();
    for (const link of links.values()) {
      if (link.raw && !link.busy && now - link.lastStatusAt > statusEveryMs) {
        void refreshStatus(link);
      }
    }
    if (ticks % SWEEP_EVERY_TICKS === 0) {
      await step("sweep", async () => {
        const swept = await sweepPrintJobs(db, actor());
        if (swept.unknown || swept.failed) log.warn(swept, "print jobs swept");
      });
    }
  };
  const runTick = () => {
    if (current || closed) return;
    current = tick().finally(() => {
      current = null;
    });
  };
  const timer = setInterval(runTick, tickMs);
  const pinger = setInterval(heartbeat, pingMs);
  const sweeper = setInterval(() => limiter.sweep(), FAILURE_WINDOW_MS);
  runTick();
  log.info({ port }, "print gateway listening");

  return {
    port,
    connected: () => [...links.values()].filter((l) => l.raw).map((l) => l.printerId),
    close: async () => {
      closed = true;
      clearInterval(timer);
      clearInterval(pinger);
      clearInterval(sweeper);
      await current;
      for (const demo of demos.values()) demo.stop();
      for (const link of links.values()) closeLink(link, "gateway stopping");
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
