import { connect } from "node:net";

/** Structural match of the documents `MalwareScanner` port (integrations import no module). */
export type ScanVerdict = { status: "clean" } | { status: "infected"; signature: string };
export interface MalwareScanner {
  scan(bytes: AsyncIterable<Uint8Array>): Promise<ScanVerdict>;
}

/**
 * ClamAV's clamd over TCP, `INSTREAM` command (ADR-063): `zINSTREAM\0`,
 * then chunks each prefixed by a 4-byte big-endian length, then a zero
 * length; clamd answers `stream: OK`, `stream: <signature> FOUND`, or an
 * `... ERROR` (for example when its `StreamMaxLength` is exceeded). Anything
 * but OK or FOUND throws: a file that was not scanned is never clean.
 * Own client instead of a package: the protocol is a few lines.
 */
export interface ClamdOptions {
  host: string;
  port: number;
  /** Bytes per INSTREAM chunk (clamd's default limit is far above this). */
  chunkBytes?: number;
  /** Our own cap; clamd's StreamMaxLength must be at least this (compose sets 250M). */
  maxBytes?: number;
  timeoutMs?: number;
}

const MB = 1024 * 1024;
const FOUND = /^stream: (.+) FOUND$/;

/** `tcp://host:port`, the form of `CLAMD_URL`. */
export function parseClamdUrl(url: string): { host: string; port: number } {
  const parsed = new URL(url);
  if (parsed.protocol !== "tcp:" || !parsed.hostname || !parsed.port) {
    throw new Error("CLAMD_URL must look like tcp://host:3310");
  }
  return { host: parsed.hostname.replace(/^\[(.*)\]$/, "$1"), port: Number(parsed.port) };
}

export function createClamdScanner(options: ClamdOptions): MalwareScanner {
  const chunkBytes = options.chunkBytes ?? 64 * 1024;
  const maxBytes = options.maxBytes ?? 250 * MB;
  const timeoutMs = options.timeoutMs ?? 5 * 60_000;

  return {
    scan(bytes) {
      return new Promise<ScanVerdict>((resolve, reject) => {
        const socket = connect({ host: options.host, port: options.port });
        const source = bytes[Symbol.asyncIterator]();
        const replies: Buffer[] = [];
        let settled = false;
        const finish = (error: Error | null, verdict?: ScanVerdict) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          socket.destroy();
          // Release the source (an object storage stream) also when it is stalled.
          void source.return?.()?.catch(() => undefined);
          if (error) reject(error);
          else resolve(verdict!);
        };
        const timer = setTimeout(() => finish(new Error("clamd scan timed out")), timeoutMs);
        socket.on("error", (error) =>
          finish(new Error(`clamd connection failed: ${error.message}`)),
        );
        socket.on("data", (data) => replies.push(data));
        socket.on("end", () => {
          const reply = Buffer.concat(replies).toString("utf8").replace(/\0+$/, "").trim();
          if (reply === "stream: OK") return finish(null, { status: "clean" });
          const found = FOUND.exec(reply);
          // AlertExceedsMax: clamd could not scan it all. Not clean, and not proof of malware.
          if (found?.[1]!.startsWith("Heuristics.Limits.Exceeded")) {
            return finish(
              new Error(`clamd could not scan the whole file: ${found[1]!.slice(0, 200)}`),
            );
          }
          if (found)
            return finish(null, { status: "infected", signature: found[1]!.slice(0, 200) });
          finish(new Error(`clamd could not scan the file: ${reply.slice(0, 200) || "no answer"}`));
        });

        const write = (data: Uint8Array) =>
          new Promise<void>((done, fail) => {
            socket.write(data, (error) => (error ? fail(error) : done()));
          });
        socket.once("connect", () => {
          void (async () => {
            await write(Buffer.from("zINSTREAM\0"));
            let total = 0;
            for (let next = await source.next(); !next.done; next = await source.next()) {
              if (settled) return;
              const part = next.value;
              total += part.byteLength;
              if (total > maxBytes) throw new Error("file is above the clamd scan limit");
              for (let offset = 0; offset < part.byteLength; offset += chunkBytes) {
                const slice = part.subarray(offset, offset + chunkBytes);
                const header = Buffer.alloc(4);
                header.writeUInt32BE(slice.byteLength);
                await write(Buffer.concat([header, slice]));
              }
            }
            await write(Buffer.alloc(4));
          })().catch((error: unknown) =>
            finish(error instanceof Error ? error : new Error(String(error))),
          );
        });
      });
    },
  };
}
