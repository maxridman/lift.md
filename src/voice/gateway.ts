import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import { WebSocket, WebSocketServer } from "ws";

import {
  claimedEngine,
  verifyUpstream,
  VOICE_AUTH_SCHEME,
  VOICE_SIGNATURE_HEADER,
} from "@/composition";
import { getEngineIdentity, secretaryWorker, type TalkModel } from "@/modules/secretary";
import type { Db } from "@/platform/db/transaction";
import type { Logger } from "@/platform/logger";

import { holdConversation, type SessionTimes } from "./session";

/**
 * The voice service's door (ADR-123): ElevenLabs connects here once for each
 * call. A connection is taken only when it is signed for our own engine and
 * our own address, and only for a call that someone asked for in the CRM
 * (session.ts). Browsers never connect here.
 */
export interface VoiceGatewayOptions {
  db: Db;
  port: number;
  host?: string;
  log: Logger;
  model: TalkModel;
  /** The address the provider connects to; it is part of what is signed. */
  publicUrl: string;
  times?: Partial<SessionTimes>;
}
export interface VoiceGateway {
  port: number;
  close(): Promise<void>;
}

/** The whole conversation comes in one frame, at most ten minutes of talk. */
const MAX_FRAME_BYTES = 1024 * 1024;
const MAX_CALLS = 50;
/** More than the calls, so strangers' idle sockets don't take their places. */
const MAX_CONNECTIONS = 300;
/** Signature checks at once; each reads one row. */
const MAX_CHECKS = 10;
const UPGRADE_TIMEOUT_MS = 10_000;
/** Time for the last words of a stopped service's calls to be written. */
const CLOSE_MS = 5_000;

function refuse(socket: Duplex, status: 401 | 404 | 503, text: string) {
  // The other side may never close its half, and the socket would keep its place.
  const drop = () => socket.destroy();
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, drop);
  setTimeout(drop, 2_000).unref();
}

export async function startVoiceGateway(options: VoiceGatewayOptions): Promise<VoiceGateway> {
  const { db, log, model, publicUrl } = options;
  const path = new URL(publicUrl).pathname;
  const lines = new Map<string, WebSocket>();
  const talks = new Set<Promise<void>>();
  let checks = 0;

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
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

  /** The engine the connection is proven to be for, else null. */
  const provenEngine = async (req: IncomingMessage): Promise<string | null> => {
    const signature = req.headers[VOICE_SIGNATURE_HEADER];
    const engineId = claimedEngine(signature);
    if (!engineId) return null;
    const engine = await getEngineIdentity(db, secretaryWorker(), { engineId });
    return engine && verifyUpstream(signature, engine, publicUrl) ? engineId : null;
  };

  const onUpgrade = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (new URL(req.url ?? "/", "http://voice").pathname !== path) {
      return refuse(socket, 404, "Not Found");
    }
    if (checks >= MAX_CHECKS || talks.size >= MAX_CALLS)
      return refuse(socket, 503, "Service Unavailable");
    checks += 1;
    const engineId = await provenEngine(req).finally(() => {
      checks -= 1;
    });
    if (!engineId) {
      log.warn("voice connection refused: not signed for us");
      return refuse(socket, 401, "Unauthorized");
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const talk = holdConversation(ws, {
        db,
        log,
        model,
        engineId,
        authScheme: VOICE_AUTH_SCHEME,
        lines,
        times: options.times,
      }).finally(() => talks.delete(talk));
      talks.add(talk);
    });
  };

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on("error", () => socket.destroy());
    onUpgrade(req, socket, head).catch((error: unknown) => {
      log.error({ err: error }, "voice upgrade failed");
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
  server.on("error", (error) => log.error({ err: error }, "voice server error"));
  const port = (server.address() as AddressInfo).port;
  log.info({ port }, "voice service listening");

  return {
    port,
    close: async () => {
      for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) client.close(1001, "service stopping");
      }
      const late = new Promise((resolve) => setTimeout(resolve, CLOSE_MS).unref());
      await Promise.race([Promise.all(talks), late]);
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
