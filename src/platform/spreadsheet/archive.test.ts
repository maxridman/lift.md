import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { checkZipArchive } from "./archive";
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
