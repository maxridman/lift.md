import { randomBytes } from "node:crypto";

import fc from "fast-check";

import { createSecretBox, parseMasterKeys } from "./crypto";

const key1 = randomBytes(32).toString("base64");
const key2 = randomBytes(32).toString("base64");

describe("secret box (AES-256-GCM)", () => {
  const box = createSecretBox(parseMasterKeys(`1:${key1}`));

  it("round-trips any UTF-8 text", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme" }),
        (text) => box.open(box.seal(text, "t"), "t") === text,
      ),
      { numRuns: 200 },
    );
  });

  it("uses a fresh 12-byte nonce every time", () => {
    const a = box.seal("same", "t");
    const b = box.seal("same", "t");
    expect(a.nonce).toHaveLength(12);
    expect(a.nonce.equals(b.nonce)).toBe(false);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });

  it("detects a tampered ciphertext, nonce or key version", () => {
    const sealed = box.seal("e-Factura API password", "t");
    const ciphertext = Buffer.from(sealed.ciphertext);
    ciphertext[0] = (ciphertext[0] ?? 0) ^ 1;
    expect(() => box.open({ ...sealed, ciphertext }, "t")).toThrow();
    const nonce = Buffer.from(sealed.nonce);
    nonce[0] = (nonce[0] ?? 0) ^ 1;
    expect(() => box.open({ ...sealed, nonce }, "t")).toThrow();
    expect(() => box.open({ ...sealed, keyVersion: 9 }, "t")).toThrow(/key version/);
    expect(() => box.open({ ...sealed, nonce: sealed.nonce.subarray(0, 8) }, "t")).toThrow(/nonce/);
  });

  it("refuses an empty context, so binding is never forgotten", () => {
    expect(() => box.seal("x", "")).toThrow(/context/);
  });

  it("binds the ciphertext to its context (associated data)", () => {
    const sealed = box.seal("secret", "integration:efactura");
    expect(box.open(sealed, "integration:efactura")).toBe("secret");
    expect(() => box.open(sealed, "integration:saltedge")).toThrow();
  });

  it("seals with the newest key and still opens values sealed with an older one", () => {
    const old = box.seal("rotated", "t");
    const rotated = createSecretBox(parseMasterKeys(`1:${key1},2:${key2}`));
    expect(rotated.open(old, "t")).toBe("rotated");
    expect(rotated.seal("new", "t").keyVersion).toBe(2);
  });
});

describe("parseMasterKeys", () => {
  it.each([
    ["", "empty"],
    ["1:c2hvcnQ=", "not 32 bytes"],
    [`x:${key1}`, "bad version"],
    [`1:${key1},1:${key2}`, "duplicate version"],
  ])("refuses %j (%s) without echoing the key", (value) => {
    let message = "";
    try {
      parseMasterKeys(value);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/CREDENTIALS_MASTER_KEY/);
    expect(message).not.toContain(key1);
    expect(message).not.toContain(key2);
  });
});
