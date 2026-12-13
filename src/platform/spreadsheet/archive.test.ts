import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";

import { afterAll, describe, expect, it } from "vitest";

import { checkZipArchive, checkZipFile } from "./archive";
import { writeWorkbook } from "./stream";

/** A minimal zip with stored-size headers as given (the data itself is deflated). */
function zip(entries: { name: string; data: Buffer; claimSize?: number }[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const body = deflateRawSync(e.data);
    const name = Buffer.from(e.name);
    const size = e.claimSize ?? e.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

const limits = {
  maxEntries: 50,
  maxEntryBytes: 1_000_000,
  maxTotalBytes: 2_000_000,
  maxRatio: 100,
};

describe("checkZipArchive", () => {
  it("accepts a real workbook", async () => {
    const bytes = await writeWorkbook([{ name: "Clienti", header: ["a"], rows: [["x"]] }]);
    expect(checkZipArchive(bytes, limits)).toEqual({ ok: true });
  });

  it("refuses a highly compressed entry (a zip bomb) without inflating it", () => {
    const bomb = zip([{ name: "xl/sharedStrings.xml", data: Buffer.alloc(900_000) }]);
    expect(checkZipArchive(bomb, limits)).toEqual({ ok: false, reason: "ratio" });
  });

  it("refuses entries over the size caps, too many entries and non-zip bytes", () => {
    const big = zip([{ name: "a", data: Buffer.from("x".repeat(100)), claimSize: 5_000_000 }]);
    expect(checkZipArchive(big, { ...limits, maxRatio: 1e9 })).toEqual({
      ok: false,
      reason: "entry_size",
    });
    const many = zip(
      Array.from({ length: 51 }, (_, i) => ({ name: `f${i}`, data: Buffer.from("x") })),
    );
    expect(checkZipArchive(many, limits)).toEqual({ ok: false, reason: "entries" });
    const total = zip(
      Array.from({ length: 3 }, (_, i) => ({
        name: `f${i}`,
        data: Buffer.from("y"),
        claimSize: 900_000,
      })),
    );
    expect(checkZipArchive(total, { ...limits, maxRatio: 1e9 })).toEqual({
      ok: false,
      reason: "total_size",
    });
    expect(checkZipArchive(new TextEncoder().encode("not a zip"), limits)).toEqual({
      ok: false,
      reason: "not_zip",
    });
  });

  it("refuses an entry that inflates to more than it declares", () => {
    const liar = zip([{ name: "a", data: Buffer.from("z".repeat(5_000)), claimSize: 100 }]);
    expect(checkZipArchive(liar, { ...limits, maxRatio: 1e9 })).toEqual({
      ok: false,
      reason: "entry_size",
    });
  });
});

/**
 * The same zip written the ZIP64 way: the end record and each central entry
 * say 0xFFFFFFFF, and the real values sit in the ZIP64 end record and in
 * each entry's 0x0001 extra field.
 */
function zip64(entries: { name: string; data: Buffer; claimSize?: number }[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const body = deflateRawSync(e.data);
    const name = Buffer.from(e.name);
    const size = e.claimSize ?? e.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(name.length, 26);
    const extra = Buffer.alloc(4 + 24);
    extra.writeUInt16LE(0x0001, 0);
    extra.writeUInt16LE(24, 2);
    extra.writeBigUInt64LE(BigInt(size), 4);
    extra.writeBigUInt64LE(BigInt(body.length), 12);
    extra.writeBigUInt64LE(BigInt(offset), 20);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(0xffffffff, 20);
    central.writeUInt32LE(0xffffffff, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(0xffffffff, 42);
    locals.push(local, name, body);
    centrals.push(central, name, extra);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end64 = Buffer.alloc(56);
  end64.writeUInt32LE(0x06064b50, 0);
  end64.writeBigUInt64LE(44n, 4);
  end64.writeBigUInt64LE(BigInt(entries.length), 24);
  end64.writeBigUInt64LE(BigInt(entries.length), 32);
  end64.writeBigUInt64LE(BigInt(cd.length), 40);
  end64.writeBigUInt64LE(BigInt(offset), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(offset + cd.length), 8);
  locator.writeUInt32LE(1, 16);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0xffff, 8);
  end.writeUInt16LE(0xffff, 10);
  end.writeUInt32LE(0xffffffff, 12);
  end.writeUInt32LE(0xffffffff, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end64, locator, end]));
}

describe("checkZipFile", () => {
  const dir = mkdtempSync(join(tmpdir(), "zipcheck-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  const onDisk = (bytes: Uint8Array) => {
    n += 1;
    const path = join(dir, `z${n}.zip`);
    writeFileSync(path, bytes);
    return path;
  };
  const fileLimits = { maxEntries: 50, maxTotalBytes: 3_000_000, maxRatio: 100, ratioFloor: 1_000 };
  // Varied text compresses about 2:1, like real sheet XML does not exceed 100:1.
  const text = (size: number) =>
    Buffer.from(
      Array.from({ length: size }, (_, i) => String.fromCharCode(33 + ((i * 7919) % 90))).join(""),
    );

  it("accepts a real workbook and a plain zip", async () => {
    const bytes = await writeWorkbook([{ name: "Company", header: ["a"], rows: [["x"]] }]);
    expect(await checkZipFile(onDisk(bytes), fileLimits)).toEqual({ ok: true });
    expect(await checkZipFile(onDisk(zip([{ name: "a", data: text(5_000) }])), fileLimits)).toEqual(
      {
        ok: true,
      },
    );
  });

  it("refuses an entry compressed more than the ratio allows", async () => {
    const bomb = zip([{ name: "xl/sharedStrings.xml", data: Buffer.alloc(900_000) }]);
    expect(await checkZipFile(onDisk(bomb), fileLimits)).toEqual({ ok: false, reason: "ratio" });
  });

  it("refuses a file over the total uncompressed size", async () => {
    const big = zip(
      Array.from({ length: 4 }, (_, i) => ({
        name: `f${i}`,
        data: text(1_000),
        claimSize: 900_000,
      })),
    );
    expect(await checkZipFile(onDisk(big), { ...fileLimits, maxRatio: 1e9 })).toEqual({
      ok: false,
      reason: "total_size",
    });
  });

  it("refuses too many entries", async () => {
    const many = zip(Array.from({ length: 51 }, (_, i) => ({ name: `f${i}`, data: text(10) })));
    expect(await checkZipFile(onDisk(many), fileLimits)).toEqual({ ok: false, reason: "entries" });
  });

  it("refuses an entry that inflates to more than it declares", async () => {
    const liar = zip([{ name: "a", data: Buffer.from("z".repeat(50_000)), claimSize: 100 }]);
    expect(await checkZipFile(onDisk(liar), { ...fileLimits, maxRatio: 1e9 })).toEqual({
      ok: false,
      reason: "entry_size",
    });
  });

  it("refuses bytes that are not a zip, and an empty file", async () => {
    expect(await checkZipFile(onDisk(new TextEncoder().encode("not a zip")), fileLimits)).toEqual({
      ok: false,
      reason: "not_zip",
    });
    expect(await checkZipFile(onDisk(new Uint8Array()), fileLimits)).toEqual({
      ok: false,
      reason: "not_zip",
    });
  });

  it("reads the ZIP64 end record and extra fields", async () => {
    expect(
      await checkZipFile(onDisk(zip64([{ name: "a", data: text(5_000) }])), fileLimits),
    ).toEqual({
      ok: true,
    });
    const bomb = zip64([{ name: "a", data: Buffer.alloc(900_000) }]);
    expect(await checkZipFile(onDisk(bomb), fileLimits)).toEqual({ ok: false, reason: "ratio" });
    const big = zip64([{ name: "a", data: text(1_000), claimSize: 5_000_000 }]);
    expect(await checkZipFile(onDisk(big), { ...fileLimits, maxRatio: 1e9 })).toEqual({
      ok: false,
      reason: "total_size",
    });
  });

  it("measures the ratio over the whole file too", async () => {
    // Each entry is under the floor, so only the overall ratio catches them.
    const many = zip(
      Array.from({ length: 40 }, (_, i) => ({ name: `f${i}`, data: Buffer.alloc(900) })),
    );
    expect(await checkZipFile(onDisk(many), { ...fileLimits, maxRatio: 50 })).toEqual({
      ok: false,
      reason: "ratio",
    });
  });
});
