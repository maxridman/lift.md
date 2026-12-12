/**
 * Outbound endpoint allowlists (docs/SECURITY.md, SSRF). A saved setting
 * may only point at https on the listed domains: no userinfo, no port.
 */
export const SFS_DOMAINS = ["fisc.md", "sfs.md"] as const;

export function isHttpsOnDomains(value: string, domains: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}
