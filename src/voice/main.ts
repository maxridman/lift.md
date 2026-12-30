/**
 * Voice process (docs/ARCHITECTURE.md section 3.5, ADR-123): the service
 * ElevenLabs connects to while someone talks to the secretary. Same image as
 * the worker, started as `tsx src/voice/main.ts` (`pnpm voice:dev` locally).
 * Connects as lift_app. Without ANTHROPIC_API_KEY or VOICE_PUBLIC_URL it only
 * answers /health, so nobody can call yet.
 */
import { createServer } from "node:http";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { talkModelFromEnv } from "@/composition";
import { poolConfig } from "@/platform/db";
import { parseServerEnv } from "@/platform/env";
import { createLogger } from "@/platform/logger";

import { startVoiceGateway } from "./gateway";

/** Only /health, so the host sees a running service. */
function idle(port: number): { close(): Promise<void> } {
  const server = createServer((req, res) => {
    res.writeHead(req.url === "/health" ? 200 : 503, { "Cache-Control": "no-store" }).end();
  }).listen(port);
  return { close: () => new Promise((resolve) => server.close(() => resolve())) };
}

async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const log = createLogger({ level: env.LOG_LEVEL }).child({ process: "voice" });
  const pool = new Pool(poolConfig(env.DATABASE_URL));
  pool.on("error", (error) => log.error({ err: error }, "database connection lost"));
  const model = talkModelFromEnv(env);
  const publicUrl = env.VOICE_PUBLIC_URL;
  if (!model || !publicUrl) {
    log.warn({ model: !!model, address: !!publicUrl }, "voice service is not set up");
  }
  const service =
    model && publicUrl
      ? await startVoiceGateway({ db: drizzle(pool), port: env.VOICE_PORT, log, model, publicUrl })
      : idle(env.VOICE_PORT);

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, "voice service stopping");
    await service.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  createLogger({ level: "error" }).error({ err: error }, "voice service failed to start");
  process.exit(1);
});
