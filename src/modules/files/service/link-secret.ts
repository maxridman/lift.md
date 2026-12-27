import {
  createHash,
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";

import { visitorAddress } from "../engine/link";

/**
 * The secrets of an external link (ADR-111): its address, its password and
 * the cookie that keeps it open. The database holds only what can't be
 * turned back into the first two.
 */
const SCRYPT = { N: 16_384, r: 8, p: 5 } as const;
const KEY_BYTES = 32;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export const newLinkToken = (): string => randomBytes(32).toString("base64url");
export const linkTokenHash = (token: string): string => sha256(token);

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((done, fail) =>
    scryptCallback(password.normalize("NFKC"), salt, KEY_BYTES, SCRYPT, (error, key) =>
      error ? fail(error) : done(key),
    ),
  );

/** `salt.key`, both base64url. */
export async function hashLinkPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt)).toString("base64url")}`;
}

export async function linkPasswordMatches(password: string, stored: string): Promise<boolean> {
  const [salt = "", key = ""] = stored.split(".");
  const expected = Buffer.from(key, "base64url");
  const given = await derive(password, Buffer.from(salt, "base64url"));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

type Keyed = { id: string; passwordHash: string };

/** Signed with the link's own password hash, so nothing else opens with it. */
const sign = (link: Keyed, what: string) =>
  createHmac("sha256", link.passwordHash).update(`${link.id}:${what}`).digest("base64url");

/** One cookie name per link, so two links stay open side by side; says nothing about either. */
export const linkCookieName = (token: string): string =>
  `lift_link_${linkTokenHash(token).slice(0, 16)}`;

export function openCookie(link: Keyed, until: Date): string {
  const at = String(until.getTime());
  return `${at}.${sign(link, `open:${at}`)}`;
}

export function cookieOpens(link: Keyed, cookie: string | undefined, now: Date): boolean {
  const match = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(cookie ?? "");
  if (!match || Number(match[1]) <= now.getTime()) return false;
  return timingSafeEqual(Buffer.from(sign(link, `open:${match[1]}`)), Buffer.from(match[2]!));
}

/** A visitor as the try counter keeps them: can't be matched between links or read back. */
export const visitorHash = (link: Keyed, ip: string | undefined): string =>
  sign(link, `visitor:${visitorAddress(ip)}`);
