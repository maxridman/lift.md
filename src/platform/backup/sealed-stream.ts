import { createCipheriv, createDecipheriv, type DecipherGCM, randomBytes } from "node:crypto";
import { Transform, type TransformCallback } from "node:stream";

/**
 * Streaming AES-256-GCM for off-site backups (ADR-064: copies in R2 are
 * encrypted by us before upload). A sealed file is
 *   "LIFTBK1\0" | key version (1 byte) | IV (12 bytes) | ciphertext | GCM tag (16 bytes).
 * Keys come from BACKUP_ENCRYPTION_KEY in the same `version:base64` format as
 * CREDENTIALS_MASTER_KEY (platform/crypto), so an old backup still opens after
 * a new key is added. No dependency beyond node:crypto.
 */
const MAGIC = Buffer.from("LIFTBK1\0", "latin1");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + IV_BYTES;
export const SEALED_OVERHEAD = HEADER_BYTES + TAG_BYTES;

export type BackupKeys = ReadonlyMap<number, Buffer>;

export function sealStream(keys: BackupKeys, version: number): Transform {
  const key = keys.get(version);
  if (!key || key.length !== 32) throw new Error(`no 32-byte backup key version ${version}`);
  if (version < 1 || version > 255) throw new Error("backup key version must be 1 to 255");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  let started = false;
  const header = () => {
    started = true;
    return Buffer.concat([MAGIC, Buffer.from([version]), iv]);
  };
  return new Transform({
    transform(chunk: Buffer, _encoding, done: TransformCallback) {
      const out = cipher.update(chunk);
      done(null, started ? out : Buffer.concat([header(), out]));
    },
    flush(done: TransformCallback) {
      const tail = Buffer.concat([cipher.final(), cipher.getAuthTag()]);
      done(null, started ? tail : Buffer.concat([header(), tail]));
    },
  });
}

/** Opens a sealed stream; fails on a wrong key, a changed byte or a cut end. */
export function openStream(keys: BackupKeys): Transform {
  let head = Buffer.alloc(0);
  let decipher: DecipherGCM | null = null;
  // The last TAG_BYTES seen so far: they may be the tag.
  let held = Buffer.alloc(0);
  return new Transform({
    transform(chunk: Buffer, _encoding, done: TransformCallback) {
      try {
        let data = chunk;
        if (!decipher) {
          head = Buffer.concat([head, data]);
          if (head.length < HEADER_BYTES) return done();
          if (!head.subarray(0, MAGIC.length).equals(MAGIC)) {
            throw new Error("not a lift.md backup file");
          }
          const version = head[MAGIC.length]!;
          const key = keys.get(version);
          if (!key) throw new Error(`no backup key version ${version}`);
          const iv = head.subarray(MAGIC.length + 1, HEADER_BYTES);
          decipher = createDecipheriv("aes-256-gcm", key, iv);
          data = head.subarray(HEADER_BYTES);
        }
        const all = Buffer.concat([held, data]);
        const cut = Math.max(0, all.length - TAG_BYTES);
        held = all.subarray(cut);
        done(null, decipher.update(all.subarray(0, cut)));
      } catch (error) {
        done(error as Error);
      }
    },
    flush(done: TransformCallback) {
      try {
        if (!decipher) {
          if (
            head.length > 0 &&
            !head.subarray(0, MAGIC.length).equals(MAGIC.subarray(0, head.length))
          ) {
            throw new Error("not a lift.md backup file");
          }
          throw new Error("backup file is cut short");
        }
        if (held.length !== TAG_BYTES) throw new Error("backup file is cut short");
        decipher.setAuthTag(held);
        done(null, decipher.final());
      } catch (error) {
        done(error as Error);
      }
    },
  });
}
