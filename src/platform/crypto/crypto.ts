import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for secrets stored in the database: integration credentials
 * (`platform.integration_credential`) and one-time auth links
 * (`notifications.delivery.secret_ciphertext`). docs/SECURITY.md section 4.
 *
 * CREDENTIALS_MASTER_KEY holds one or more `version:base64key` pairs,
 * comma-separated. The highest version seals; every listed version opens, so a
 * key is rotated by adding a new version, re-sealing rows, then dropping the
 * old one. The optional context string is bound as associated data, so a value
 * sealed for one row or provider can't be pasted into another.
 */
export interface Sealed {
  ciphertext: Buffer; // GCM ciphertext followed by the 16-byte tag
  nonce: Buffer; // 12 bytes, random per seal
  keyVersion: number;
}

/** `context` is required associated data, for example `integration:efactura` or `delivery:<id>`. */
export interface SecretBox {
  seal(plaintext: string, context: string): Sealed;
  open(sealed: Sealed, context: string): string;
}

export type MasterKeys = ReadonlyMap<number, Buffer>;

const TAG_BYTES = 16;
const NONCE_BYTES = 12;

function requireContext(context: string): Buffer {
  if (context.length === 0) throw new Error("a secret box context is required");
  return Buffer.from(context, "utf8");
}

function invalid(reason: string): Error {
  return new Error(`CREDENTIALS_MASTER_KEY is invalid: ${reason}`);
}

/** Parses `1:<base64>,2:<base64>`. Error messages never include key material. */
export function parseMasterKeys(value: string): MasterKeys {
  const keys = new Map<number, Buffer>();
  const entries = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length === 0) throw invalid("no keys");
  for (const entry of entries) {
    const separator = entry.indexOf(":");
    const version = Number(entry.slice(0, separator));
    if (separator < 1 || !Number.isInteger(version) || version < 1) {
      throw invalid("each entry must be <version>:<base64 key> with a positive version");
    }
    if (keys.has(version)) throw invalid(`version ${version} is listed twice`);
    const key = Buffer.from(entry.slice(separator + 1), "base64");
    if (key.length !== 32) throw invalid(`version ${version} is not a 32-byte key`);
    keys.set(version, key);
  }
  return keys;
}

export function createSecretBox(keys: MasterKeys): SecretBox {
  const current = Math.max(...keys.keys());
  return {
    seal(plaintext, context) {
      const aad = requireContext(context);
      const key = keys.get(current);
      if (!key) throw invalid("no current key");
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
      cipher.setAAD(aad);
      const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      return { ciphertext: Buffer.concat([body, cipher.getAuthTag()]), nonce, keyVersion: current };
    },
    open({ ciphertext, nonce, keyVersion }, context) {
      const aad = requireContext(context);
      const key = keys.get(keyVersion);
      if (!key) throw new Error(`no master key for key version ${keyVersion}`);
      if (nonce.length !== NONCE_BYTES) throw new Error("nonce must be 12 bytes");
      if (ciphertext.length < TAG_BYTES) throw new Error("ciphertext is too short");
      const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
      decipher.setAAD(aad);
      decipher.setAuthTag(ciphertext.subarray(ciphertext.length - TAG_BYTES));
      const body = ciphertext.subarray(0, ciphertext.length - TAG_BYTES);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
    },
  };
}
