import { createServer, type Server, type Socket } from "node:net";

import { createClamdScanner, parseClamdUrl } from "./clamd";
import { createFakeScanner, EICAR } from "./fake";

/** A fake clamd: records the INSTREAM chunks it got, then answers as told. */
function fakeClamd(answer: (body: Buffer) => string | null) {
  const received: { command: string; chunks: number[]; body: Buffer }[] = [];
  const server: Server = createServer((socket: Socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (data) => {
      buffer = Buffer.concat([buffer, data]);
      const end = buffer.indexOf(0);
      if (end < 0) return;
      const command = buffer.subarray(0, end).toString();
      let offset = end + 1;
      const chunks: number[] = [];
      const parts: Buffer[] = [];
      while (buffer.length >= offset + 4) {
        const size = buffer.readUInt32BE(offset);
        if (size === 0) {
          const body = Buffer.concat(parts);
          received.push({ command, chunks, body });
          const reply = answer(body);
          if (reply === null) return; // never answers: the client must time out
          socket.end(`${reply}\0`);
          return;
        }
        if (buffer.length < offset + 4 + size) return;
        chunks.push(size);
        parts.push(buffer.subarray(offset + 4, offset + 4 + size));
        offset += 4 + size;
      }
    });
    socket.on("error", () => undefined);
  });
  return {
    received,
    async start(): Promise<number> {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no port");
      return address.port;
    },
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function* stream(...parts: (string | Uint8Array)[]): AsyncIterable<Uint8Array> {
  for (const part of parts) yield typeof part === "string" ? new TextEncoder().encode(part) : part;
}

describe("clamd INSTREAM client", () => {
  it("sends zINSTREAM, length-prefixed chunks and a zero terminator; OK is clean", async () => {
    const clamd = fakeClamd(() => "stream: OK");
    const port = await clamd.start();
    try {
      const scanner = createClamdScanner({ host: "127.0.0.1", port, chunkBytes: 4 });
      expect(await scanner.scan(stream("hello", " world"))).toEqual({ status: "clean" });
      expect(clamd.received[0]!.command).toBe("zINSTREAM");
      expect(clamd.received[0]!.body.toString()).toBe("hello world");
      expect(Math.max(...clamd.received[0]!.chunks)).toBeLessThanOrEqual(4);
    } finally {
      await clamd.stop();
    }
  });

  it("reports the signature of a FOUND answer", async () => {
    const clamd = fakeClamd(() => "stream: Win.Test.EICAR_HDB-1 FOUND");
    const port = await clamd.start();
    try {
      const scanner = createClamdScanner({ host: "127.0.0.1", port });
      expect(await scanner.scan(stream(EICAR))).toEqual({
        status: "infected",
        signature: "Win.Test.EICAR_HDB-1",
      });
    } finally {
      await clamd.stop();
    }
  });

  it("throws on a size limit or any other error answer (never clean)", async () => {
    for (const reply of [
      "stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND",
      "INSTREAM size limit exceeded. ERROR",
      "stream: Can't allocate memory ERROR",
      "garbage",
    ]) {
      const clamd = fakeClamd(() => reply);
      const port = await clamd.start();
      try {
        await expect(
          createClamdScanner({ host: "127.0.0.1", port }).scan(stream("x")),
        ).rejects.toThrow(/clamd/);
      } finally {
        await clamd.stop();
      }
    }
  });

  it("refuses a stream above its own cap before clamd sees it all", async () => {
    const clamd = fakeClamd(() => "stream: OK");
    const port = await clamd.start();
    try {
      const scanner = createClamdScanner({ host: "127.0.0.1", port, maxBytes: 8 });
      await expect(scanner.scan(stream("12345", "67890"))).rejects.toThrow(/limit/);
    } finally {
      await clamd.stop();
    }
  });

  it("times out when clamd never answers, and fails when it is down", async () => {
    const clamd = fakeClamd(() => null);
    const port = await clamd.start();
    try {
      const scanner = createClamdScanner({ host: "127.0.0.1", port, timeoutMs: 200 });
      await expect(scanner.scan(stream("x"))).rejects.toThrow(/timed out/);
    } finally {
      await clamd.stop();
    }
    await expect(
      createClamdScanner({ host: "127.0.0.1", port, timeoutMs: 500 }).scan(stream("x")),
    ).rejects.toThrow();
  });

  it("parses tcp://host:port URLs only", () => {
    expect(parseClamdUrl("tcp://clamav:3310")).toEqual({ host: "clamav", port: 3310 });
    expect(parseClamdUrl("tcp://[::1]:3310")).toEqual({ host: "::1", port: 3310 });
    expect(() => parseClamdUrl("http://clamav:3310")).toThrow();
    expect(() => parseClamdUrl("tcp://clamav")).toThrow();
  });
});

describe("fake scanner", () => {
  it("finds the EICAR test string anywhere, also across chunks", async () => {
    const scanner = createFakeScanner();
    expect(await scanner.scan(stream("abc"))).toEqual({ status: "clean" });
    const half = EICAR.length / 2;
    expect(await scanner.scan(stream("x", EICAR.slice(0, half), EICAR.slice(half)))).toEqual({
      status: "infected",
      signature: "Eicar-Test-Signature",
    });
    scanner.failNext();
    await expect(scanner.scan(stream("abc"))).rejects.toThrow();
    expect(scanner.scanned).toBe(3);
  });
});
