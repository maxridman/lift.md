import { describe, expect, it, vi } from "vitest";

import { createSoapEFactura, EFacturaNoAnswer, envelope } from "./soap";

const creds = {
  username: "api-user",
  password: "p<a&ss>",
  endpoint: "https://api-test.fisc.md/Service.svc",
};

const soap = (inner: string) =>
  `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${inner}</s:Body></s:Envelope>`;

function fetchReturning(body: string, status = 200) {
  return vi.fn(async () => new Response(body, { status }));
}

describe("e-Factura SOAP envelope", () => {
  it("carries a UsernameToken and escapes the password and the invoice XML", () => {
    const xml = envelope(
      creds,
      "PostInvoices",
      { InvoicesXml: '<Documents a="1"/>' },
      new Date("2026-12-12T10:00:00Z"),
    );
    expect(xml).toContain("<o:Username>api-user</o:Username>");
    expect(xml).toContain("p&lt;a&amp;ss&gt;");
    expect(xml).toContain("&lt;Documents a=&quot;1&quot;/&gt;");
    expect(xml).toContain("<u:Created>2026-12-12T10:00:00.000Z</u:Created>");
    expect(xml).toContain('<PostInvoices xmlns="http://tempuri.org/">');
  });
});

describe("createSoapEFactura", () => {
  it("refuses an endpoint that is not https on an SFS domain", () => {
    for (const endpoint of ["http://api-test.fisc.md/Service.svc", "https://example.com/x"]) {
      expect(() => createSoapEFactura({ ...creds, endpoint })).toThrow(/fisc\.md/);
    }
  });

  it("posts with the SOAPAction header and reads an accepted answer", async () => {
    const fetch = fetchReturning(
      soap(
        "<PostInvoicesResponse><PostInvoicesResult><RequestId>r</RequestId><TotalInvoices>1</TotalInvoices><Status>1</Status></PostInvoicesResult></PostInvoicesResponse>",
      ),
    );
    const gw = createSoapEFactura(creds, { fetch });
    await expect(gw.post("<Documents/>", "req-1")).resolves.toEqual({ accepted: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(creds.endpoint);
    expect((init.headers as Record<string, string>).soapaction).toBe(
      '"http://tempuri.org/IService/PostInvoices"',
    );
    expect(init.redirect).toBe("error");
  });

  it("reads a refused batch with its message", async () => {
    const gw = createSoapEFactura(creds, {
      fetch: fetchReturning(
        soap(
          "<PostInvoicesResponse><PostInvoicesResult><Status>3</Status><ErrorMessage>XML incorect</ErrorMessage></PostInvoicesResult></PostInvoicesResponse>",
        ),
      ),
    });
    await expect(gw.post("<Documents/>", "r")).resolves.toEqual({
      accepted: false,
      message: "XML incorect",
    });
  });

  it("turns timeouts, HTTP errors and faults into 'no answer' without the body", async () => {
    const lost = createSoapEFactura(creds, {
      fetch: vi.fn(async () => {
        throw new DOMException("timed out", "TimeoutError");
      }),
    });
    await expect(lost.post("<x/>", "r")).rejects.toBeInstanceOf(EFacturaNoAnswer);
    const http = createSoapEFactura(creds, { fetch: fetchReturning("secret body", 503) });
    const error = (await http.post("<x/>", "r").catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(EFacturaNoAnswer);
    expect(error.message).toBe("e-Factura PostInvoices: HTTP 503");
    const fault = createSoapEFactura(creds, {
      fetch: fetchReturning(soap("<s:Fault><faultstring>bad password</faultstring></s:Fault>")),
    });
    await expect(fault.post("<x/>", "r")).rejects.toThrow("SOAP fault");
    const odd = createSoapEFactura(creds, { fetch: fetchReturning(soap("<Other/>")) });
    await expect(odd.post("<x/>", "r")).rejects.toThrow("unreadable");
  });

  it("finds drafts by our id and reads statuses", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          soap(
            "<SearchInvoicesResponse><SearchInvoicesResult><Results><Invoice><Seria>EBN</Seria><Number>0000123</Number><InvoiceStatus>0</InvoiceStatus></Invoice></Results></SearchInvoicesResult></SearchInvoicesResponse>",
          ),
        ),
      )
      .mockResolvedValueOnce(new Response(soap("<SearchInvoicesResponse/>")))
      .mockResolvedValueOnce(
        new Response(
          soap(
            "<GetInvoicesStatusResponse><Result><Seria>EBN</Seria><Number>0000123</Number><InvoiceStatus>1</InvoiceStatus></Result></GetInvoicesStatusResponse>",
          ),
        ),
      );
    const gw = createSoapEFactura(creds, { fetch, newRequestId: () => "rid" });
    await expect(gw.findByExternalIds(["a", "b"])).resolves.toEqual([
      { externalId: "a", seria: "EBN", number: "0000123", status: 0 },
    ]);
    await expect(gw.getStatuses([{ seria: "EBN", number: "0000123" }])).resolves.toEqual([
      { seria: "EBN", number: "0000123", status: 1 },
    ]);
  });
});
