/**
 * External links (ADR-111, step 4). Pure: no I/O, no clock.
 *
 * Someone outside the company opens one file or one folder with a secret
 * address and a password, until a date. A wrong password counts per link and
 * address in a fixed window, and in total per link.
 */
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const LINK_DAYS_DEFAULT = 7;
export const LINK_DAYS_MAX = 90;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 100;

/** Wrong passwords from one address before it has to wait for the next window. */
export const TRIES_PER_WINDOW = 5;
export const TRY_WINDOW_MS = 15 * MINUTE_MS;
/** Wrong passwords in total before the link closes itself. */
export const TRIES_IN_TOTAL = 20;
/** How long a correct password opens the link in that browser. */
export const OPEN_MS = 30 * MINUTE_MS;
/** How long an ended link stays in My Links. */
export const ENDED_SHOWN_MS = 30 * DAY_MS;
/** How long a try is kept, and how long an ended link and its record are. */
export const TRY_KEPT_MS = DAY_MS;
export const RECORD_KEPT_MS = 365 * DAY_MS;

export const linkExpiry = (now: Date, days: number): Date =>
  new Date(now.getTime() + days * DAY_MS);

export type LinkState = "active" | "expired" | "closed" | "locked";

/** Whether the link itself still works; its target and its author are checked apart. */
export function linkState(
  link: { expiresAt: Date; closedAt: Date | null; closedBy: string | null },
  now: Date,
): LinkState {
  // Closed by nobody: closed itself after too many wrong passwords.
  if (link.closedAt) return link.closedBy ? "closed" : "locked";
  return link.expiresAt.getTime() <= now.getTime() ? "expired" : "active";
}

/** 256 random bits, base64url. */
export const isLinkToken = (token: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(token);

/**
 * What counts as one visitor. An IPv6 customer has a whole /64 of addresses,
 * so those count together; an IPv4 address written as IPv6 is that IPv4.
 */
export function visitorAddress(ip: string | undefined): string {
  if (!ip) return "unknown";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array.from({ length: zeros }, () => "0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}
