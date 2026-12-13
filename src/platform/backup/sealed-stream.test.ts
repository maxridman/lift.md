import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { describe, expect, it } from "vitest";

import { openStream, SEALED_OVERHEAD, sealStream } from "./sealed-stream";

const keys = new Map([[3, randomBytes(32)]]);

async function collect(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

function chunked(data: Buffer, size: number): Readable {
  const parts: Buffer[] = [];
  for (let i = 0; i < data.length; i += size) parts.push(data.subarray(i, i + size));
  return Readable.from(parts);
}

async function roundTrip(data: Buffer, size: number): Promise<{ sealed: Buffer; opened: Buffer }> {
  const sealed = await collect(chunked(data, size).pipe(sealStream(keys, 3, "ctx")));
  const opened = await collect(chunked(sealed, size).pipe(openStream(keys, "ctx")));
  return { sealed, opened };
}

/** Off-site backups are encrypted by us before upload (ADR-064), with AES-256-GCM. */
describe("sealed backup stream", () => {
  it.each([0, 1, 15, 16, 17, 70_000])("round-trips %i bytes in odd chunk sizes", async (n) => {
    const data = randomBytes(n);
    const { sealed, opened } = await roundTrip(data, 7);
    expect(opened.equals(data)).toBe(true);
    expect(sealed.length).toBe(n + SEALED_OVERHEAD);
    if (n > 32) expect(sealed.includes(data.subarray(0, 32))).toBe(false);
  });

  it("refuses a changed byte, a cut end and an unknown key", async () => {
    const data = randomBytes(5000);
    const { sealed } = await roundTrip(data, 1000);

    const flipped = Buffer.from(sealed);
    flipped[100] = flipped[100]! ^ 1;
    await expect(collect(chunked(flipped, 333).pipe(openStream(keys, "ctx")))).rejects.toThrow();

    const cut = sealed.subarray(0, sealed.length - 1);
    await expect(collect(chunked(cut, 333).pipe(openStream(keys, "ctx")))).rejects.toThrow();

    const other = new Map([[4, randomBytes(32)]]);
    await expect(
      pipeline(chunked(sealed, 333), openStream(other, "ctx"), async function* (source) {
        for await (const _ of source) yield _;
      }),
    ).rejects.toThrow(/key version 3/);
  });

  it("refuses a sealed object opened under another key name (moved or swapped)", async () => {
    const { sealed } = await roundTrip(randomBytes(2000), 500);
    await expect(collect(chunked(sealed, 333).pipe(openStream(keys, "other")))).rejects.toThrow();
  });

  it("refuses something that is not a sealed backup", async () => {
    await expect(
      collect(
        chunked(Buffer.from("PGDMP not sealed at all, just text"), 5).pipe(openStream(keys, "ctx")),
      ),
    ).rejects.toThrow(/not a lift.md backup/);
  });
});
