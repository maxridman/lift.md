import { createECDH } from "node:crypto";

/**
 * The public key that belongs to a VAPID private key (ADR-119). The host can
 * make the private key itself, so nobody ever sees it; the worker names the
 * public one, which every browser gets anyway.
 */
export function vapidPublicKeyOf(privateKey: string): string {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));
  return ecdh.getPublicKey().toString("base64url");
}
