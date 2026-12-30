import { createPublicKey, verify } from "node:crypto";

import { z } from "zod";

/**
 * Proves that a connection to our voice service comes from ElevenLabs, for
 * our engine and our address (ADR-123). Each connection carries a short-lived
 * JWT signed with ML-DSA-44 by a key that belongs to our workspace; the keys
 * come with the engine over our own API key. The checks follow the official
 * SDK 2.86.0 (wrapper/speech-engine/upstreamAuth.js).
 */
export const SIGNATURE_HEADER = "x-elevenlabs-speech-engine-signature";
export const AUTH_SCHEME = "ml-dsa-44";

const ALG = "ML-DSA-44";
const PUBLIC_KEY_BYTES = 1312;
const SIGNATURE_BYTES = 2420;
const LEEWAY_S = 60;
const MAX_TOKEN = 16_384;

export interface EngineKeys {
  engineId: string;
  issuer: string;
  keys: { kid: string; pub: string }[];
}

const headerSchema = z.object({ alg: z.literal(ALG), kid: z.string(), crit: z.never().optional() });
const claimsSchema = z.object({
  iss: z.string(),
  sub: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  workspace_id: z.string(),
  speech_engine_id: z.string(),
  exp: z.number(),
  iat: z.number(),
  nbf: z.number().optional(),
});
type Claims = z.infer<typeof claimsSchema>;

/** Canonical base64url only: one text for one value. */
function decode(text: string): Buffer | null {
  const bytes = Buffer.from(text, "base64url");
  return bytes.toString("base64url") === text ? bytes : null;
}
function json(text: string): unknown {
  try {
    return JSON.parse(decode(text)?.toString("utf8") ?? "null") as unknown;
  } catch {
    return null;
  }
}

/** The token of the signature header; null when missing, repeated or not a Bearer token. */
function tokenOf(header: string | string[] | undefined): string[] | null {
  if (typeof header !== "string" || header.length > MAX_TOKEN) return null;
  const parts = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(header);
  return parts ? parts.slice(1) : null;
}

/** The engine a connection says it is for. Unproven: use it only to find that engine's keys. */
export function claimedEngine(header: string | string[] | undefined): string | null {
  const token = tokenOf(header);
  const claims = claimsSchema.safeParse(token && json(token[1]!));
  return claims.success ? claims.data.speech_engine_id : null;
}

function signedBy(pub: string, signed: string, signature: Buffer): boolean {
  if (Buffer.from(pub, "base64url").length !== PUBLIC_KEY_BYTES) return false;
  try {
    const key = createPublicKey({ key: { kty: "AKP", alg: ALG, pub }, format: "jwk" });
    return verify(null, Buffer.from(signed, "ascii"), key, signature);
  } catch {
    return false;
  }
}

function meantForUs(claims: Claims, engine: EngineKeys, url: string, now: number): boolean {
  const audience = typeof claims.aud === "string" ? [claims.aud] : claims.aud;
  return (
    claims.iss === engine.issuer &&
    claims.workspace_id === engine.issuer.split("/").at(-1) &&
    claims.sub === engine.engineId &&
    claims.speech_engine_id === engine.engineId &&
    audience.includes(url) &&
    now <= claims.exp + LEEWAY_S &&
    now >= claims.iat - LEEWAY_S &&
    (claims.nbf === undefined || now >= claims.nbf - LEEWAY_S)
  );
}

/** True only for a connection signed by one of the engine's keys, for this address, now. */
export function verifyUpstream(
  header: string | string[] | undefined,
  engine: EngineKeys,
  url: string,
  now: Date = new Date(),
): boolean {
  const token = tokenOf(header);
  if (!token) return false;
  const [head, body, tail] = token as [string, string, string];
  const parsed = headerSchema.safeParse(json(head));
  const claims = claimsSchema.safeParse(json(body));
  const signature = decode(tail);
  if (!parsed.success || !claims.success || signature?.length !== SIGNATURE_BYTES) return false;
  const key = engine.keys.find((k) => k.kid === parsed.data.kid);
  return (
    !!key &&
    meantForUs(claims.data, engine, url, now.getTime() / 1000) &&
    signedBy(key.pub, `${head}.${body}`, signature)
  );
}
