import { crc32 } from "node:zlib";

import { describe, expect, it } from "vitest";

import { uniqueName, type ZipEntry, zipStream } from "./zip";

async function collect(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  for await (const chunk of stream) parts.push(chunk);
  return Buffer.concat(parts);
}

async function* from(entries: ZipEntry[]): AsyncGenerator<ZipEntry> {
  for (const e of entries) yield e;
}

/** Reads the central directory back and checks every entry against its local copy. */
function readZip(zip: Buffer): { name: string; bytes: Buffer }[] {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  const out: { name: string; bytes: Buffer }[] = [];
  for (let i = 0; i < count; i += 1) {
    expect(zip.readUInt32LE(p)).toBe(0x02014b50);
    const crc = zip.readUInt32LE(p + 16);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const offset = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    expect(zip.readUInt32LE(offset)).toBe(0x04034b50);
    const localNameLen = zip.readUInt16LE(offset + 26);
    const start = offset + 30 + localNameLen;
    const bytes = zip.subarray(start, start + size);
    expect(crc32(bytes)).toBe(crc);
    out.push({ name, bytes });
    p += 46 + nameLen;
  }
  return out;
}

describe("zipStream", () => {
  it("writes a stored archive with UTF-8 names that reads back byte for byte", async () => {
    const zip = await collect(
      zipStream(
        from([
          { name: "SW-2026-00001-v1 Asociația.pdf", bytes: Buffer.from("%PDF-1 one") },
          { name: "SW-2026-00002-v1 Ромашка.pdf", bytes: Buffer.from("%PDF-1 two") },
        ]),
      ),
    );
    expect(readZip(zip)).toEqual([
      { name: "SW-2026-00001-v1 Asociația.pdf", bytes: Buffer.from("%PDF-1 one") },
      { name: "SW-2026-00002-v1 Ромашка.pdf", bytes: Buffer.from("%PDF-1 two") },
    ]);
  });

  it("writes an empty archive", async () => {
    const zip = await collect(zipStream(from([])));
    expect(zip.length).toBe(22);
    expect(readZip(zip)).toEqual([]);
  });

  it("renames duplicate names instead of overwriting", async () => {
    const zip = await collect(
      zipStream(
        from([
          { name: "a.pdf", bytes: Buffer.from("1") },
          { name: "A.pdf", bytes: Buffer.from("2") },
        ]),
      ),
    );
    expect(readZip(zip).map((e) => e.name)).toEqual(["a.pdf", "A (2).pdf"]);
  });

  it("aborts the stream when an entry fails", async () => {
    async function* failing(): AsyncGenerator<ZipEntry> {
      yield { name: "a.pdf", bytes: Buffer.from("1") };
      throw new Error("storage down");
    }
    await expect(collect(zipStream(failing()))).rejects.toThrow("storage down");
  });
});

describe("uniqueName", () => {
  it("numbers repeats before the extension", () => {
    const taken = new Set<string>();
    expect([
      uniqueName("x.pdf", taken),
      uniqueName("x.pdf", taken),
      uniqueName("x", taken),
      uniqueName("x", taken),
    ]).toEqual(["x.pdf", "x (2).pdf", "x", "x (2)"]);
  });
});
