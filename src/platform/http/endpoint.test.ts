import { describe, expect, it } from "vitest";

import { isHttpsOnDomains, SFS_DOMAINS } from "./endpoint";

const isEFacturaEndpoint = (url: string) => isHttpsOnDomains(url, SFS_DOMAINS);
const EFACTURA_TEST_ENDPOINT = "https://api-test.fisc.md/Service.svc";

describe("isHttpsOnDomains (SFS)", () => {
  it.each([
    [EFACTURA_TEST_ENDPOINT, true],
    ["https://api.fisc.md/Service.svc", true],
    ["https://efactura.sfs.md/api", true],
    ["http://api-test.fisc.md/Service.svc", false],
    ["https://fisc.md.evil.example/Service.svc", false],
    ["https://evilfisc.md/Service.svc", false],
    ["https://user:pw@api.fisc.md/", false],
    ["https://api.fisc.md:8443/", false],
    ["not a url", false],
  ])("%s → %s", (url, ok) => {
    expect(isEFacturaEndpoint(url)).toBe(ok);
  });
});
