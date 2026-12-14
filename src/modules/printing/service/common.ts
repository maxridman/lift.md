import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { PermissionCode } from "@/platform/actor";

/**
 * Shared bits of the printing services (ADR-072). Printer secrets are random
 * 256-bit values, so a plain SHA-256 is enough to store them (like API
 * tokens; a slow hash guards guessable passwords, not these).
 */
export const MANAGE = "printing.printers.manage" satisfies PermissionCode;
/** Sending stickers to a printer: the people who print the A4 sheet today. */
export const SEND = "register.qr.manage" satisfies PermissionCode;

export interface PrintingDeps {
  now?: () => Date;
  random?: (size: number) => Uint8Array;
  /** Key the demo printer's secret is derived from (BETTER_AUTH_SECRET). */
  demoKey?: string;
}

export const nowOf = (deps: PrintingDeps) => (deps.now ?? (() => new Date()))();

export function newSecret(deps: PrintingDeps): string {
  return Buffer.from((deps.random ?? randomBytes)(32)).toString("base64url");
}

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

export function secretMatches(secret: string, hash: string): boolean {
  const given = Buffer.from(hashSecret(secret), "hex");
  const expected = Buffer.from(hash, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * The demo printer's secret: derived, so the gateway can log the demo
 * printer in without storing its secret anywhere.
 */
export function demoSecret(key: string, serial: string): string {
  if (key.length < 32) throw new Error("demo printer key is too short");
  return createHmac("sha256", key).update(`lift.md demo printer:${serial}`).digest("base64url");
}
