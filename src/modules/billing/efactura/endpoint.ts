import { isHttpsOnDomains, SFS_DOMAINS } from "@/platform/http";

/**
 * Where the e-Factura API user may point (ADR-054): https on an SFS domain
 * only, so a saved setting can't send the password or invoices elsewhere.
 * The SOAP adapter checks again. Test server:
 * https://api-test.fisc.md/Service.svc (SFS guide, 2020).
 */
export const EFACTURA_HOSTS_HINT = "*.fisc.md or *.sfs.md";
export const EFACTURA_TEST_ENDPOINT = "https://api-test.fisc.md/Service.svc";

export function isEFacturaEndpoint(value: string): boolean {
  return isHttpsOnDomains(value, SFS_DOMAINS);
}
