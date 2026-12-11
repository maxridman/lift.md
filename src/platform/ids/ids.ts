import { randomBytes } from "node:crypto";

/**
 * uuid v7 (RFC 9562): 48-bit Unix milliseconds, version 7, 12-bit sequence,
 * variant 10, 62 random bits. Time-ordered, so new rows land at the end of
 * the primary key index (docs/DATABASE.md section 1).
 *
 * Without an explicit time, the 12-bit field counts up from a random start
 * within one millisecond, so ids made in the same process stay unique and
 * sorted even if the clock steps back; when it overflows the timestamp borrows
 * the next millisecond (RFC 9562 section 6.2, method 1). With an explicit time
 * (backfills, tests) the time is kept exact and the sequence is random.
 */
const MAX_MS = 2 ** 48 - 1;

let lastMs = -1;
let sequence = 0;

export function newId(at?: Date): string {
  let ms = (at ?? new Date()).getTime();
  if (!Number.isInteger(ms) || ms < 0 || ms > MAX_MS) {
    throw new RangeError("uuid v7 time must be between 1970 and the year 10889");
  }
  if (at) return format(ms, randomBytes(2).readUInt16BE() & 0xfff);
  if (ms <= lastMs) {
    ms = lastMs;
    sequence += 1;
    if (sequence > 0xfff) {
      ms += 1;
      sequence = 0;
    }
  } else {
    sequence = randomBytes(2).readUInt16BE() & 0x7ff; // leave headroom for increments
  }
  lastMs = ms;
  return format(ms, sequence);
}

function format(ms: number, seq: number): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(ms, 0, 6);
  bytes[6] = 0x70 | (seq >> 8);
  bytes[7] = seq & 0xff;
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Any RFC 9562 uuid string, any version. Zod's z.uuid() is the boundary check; this is for internal guards. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** The creation instant encoded in a uuid v7. */
export function uuidV7Timestamp(id: string): Date {
  return new Date(Number.parseInt(id.replaceAll("-", "").slice(0, 12), 16));
}
