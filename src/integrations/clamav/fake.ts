import type { MalwareScanner, ScanVerdict } from "./clamd";

/** The EICAR anti-malware test file: harmless, and every scanner reports it. */
export const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

/** Fake `MalwareScanner`: infected when the bytes contain the EICAR string. */
export function createFakeScanner(): MalwareScanner & { scanned: number; failNext(): void } {
  let fail = false;
  const fake = {
    scanned: 0,
    failNext() {
      fail = true;
    },
    async scan(bytes: AsyncIterable<Uint8Array>): Promise<ScanVerdict> {
      fake.scanned += 1;
      const parts: Buffer[] = [];
      for await (const part of bytes) parts.push(Buffer.from(part));
      if (fail) {
        fail = false;
        throw new Error("scanner unavailable");
      }
      return Buffer.concat(parts).includes(EICAR)
        ? { status: "infected", signature: "Eicar-Test-Signature" }
        : { status: "clean" };
    },
  };
  return fake;
}
