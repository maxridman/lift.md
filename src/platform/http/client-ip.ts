/**
 * The client's address, from the one header the reverse proxy in front of
 * the app sets (docs/SECURITY.md section 7): `x-forwarded-for` behind Caddy
 * (first entry; Caddy drops a client-sent one), `x-real-ip` behind
 * Railway's edge, which does not set X-Forwarded-For. Set by
 * `CLIENT_IP_HEADER`; any other header is ignored, so a client can't pick
 * its own rate-limit bucket by sending one.
 */
export const CLIENT_IP_HEADERS = ["x-forwarded-for", "x-real-ip"] as const;
export type ClientIpHeader = (typeof CLIENT_IP_HEADERS)[number];

const ADDRESS = /^[0-9A-Fa-f:.]{2,45}$/;

export function clientIp(headers: Headers, header: ClientIpHeader): string | undefined {
  const raw = headers.get(header);
  const first = (header === "x-forwarded-for" ? raw?.split(",")[0] : raw)?.trim();
  return first && ADDRESS.test(first) ? first : undefined;
}
