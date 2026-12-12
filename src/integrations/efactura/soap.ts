import { XMLBuilder, XMLParser } from "fast-xml-parser";

import { isHttpsOnDomains, SFS_DOMAINS } from "@/platform/http";

/**
 * SFS e-Factura SOAP adapter (ADR-054). The service is WCF with
 * `basicHttpBinding` and `TransportWithMessageCredential`: SOAP 1.1 over
 * HTTPS with a WS-Security UsernameToken. Built from the integration guides;
 * the operation namespace and the exact response shapes are checked against
 * the WSDL at the api-test.fisc.md spike, so they are constants here.
 * Errors never carry the request or response body (the body holds the
 * password and client data). Matches the billing `EFacturaGateway` port
 * structurally; the endpoint was checked against the SFS domains when saved.
 */
interface Credentials {
  username: string;
  password: string;
  endpoint: string;
}
interface Ref {
  seria: string;
  number: string;
}
type PostResult = { accepted: true } | { accepted: false; message: string };

/** Any failure whose outcome is unknown; the caller searches before retrying. */
export class EFacturaNoAnswer extends Error {
  override name = "EFacturaNoAnswer";
}

export const SERVICE_NS = "http://tempuri.org/";
const CONTRACT = "IService";
const WSSE = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd";
const WSU = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd";
const PASSWORD_TEXT =
  "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText";

/** ActorRole 1 = supplier; InvoicesXmlStatus 0 = unsigned (signing stays in e-Factura). */
const SUPPLIER = 1;
const UNSIGNED = 0;
/** Answers are small XML; anything bigger is refused before parsing. */
const MAX_RESPONSE_CHARS = 5 * 1024 * 1024;
/** Request status (guide): 1 accepted for execution, 2 executed, 3 error. */
const REQUEST_ERROR = 3;

const builder = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: "@_" });
const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  processEntities: true,
});

export interface SoapOptions {
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => Date;
  newRequestId?: () => string;
}

export function envelope(
  credentials: Pick<Credentials, "username" | "password">,
  operation: string,
  request: Record<string, unknown>,
  now: Date,
): string {
  const expires = new Date(now.getTime() + 5 * 60_000);
  return builder.build({
    "s:Envelope": {
      "@_xmlns:s": "http://schemas.xmlsoap.org/soap/envelope/",
      "s:Header": {
        "o:Security": {
          "@_xmlns:o": WSSE,
          "@_xmlns:u": WSU,
          "@_s:mustUnderstand": "1",
          "u:Timestamp": { "u:Created": now.toISOString(), "u:Expires": expires.toISOString() },
          "o:UsernameToken": {
            "o:Username": credentials.username,
            "o:Password": { "@_Type": PASSWORD_TEXT, "#text": credentials.password },
          },
        },
      },
      "s:Body": { [operation]: { "@_xmlns": SERVICE_NS, request } },
    },
  }) as string;
}

/** Every object in the parsed tree (depth first), to read loosely shaped results. */
function* walk(node: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(node)) {
    for (const item of node) yield* walk(item);
  } else if (node && typeof node === "object") {
    yield node as Record<string, unknown>;
    for (const value of Object.values(node)) yield* walk(value);
  }
}

const text = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : undefined;

export function createSoapEFactura(credentials: Credentials, options: SoapOptions = {}) {
  // Checked when saved too: a tampered settings row still can't send the password elsewhere.
  if (!isHttpsOnDomains(credentials.endpoint, SFS_DOMAINS)) {
    throw new Error("the e-Factura endpoint must be https on fisc.md or sfs.md");
  }
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const now = options.now ?? (() => new Date());
  const newRequestId = options.newRequestId ?? (() => crypto.randomUUID());

  async function call(operation: string, request: Record<string, unknown>) {
    let response: Response;
    try {
      response = await doFetch(credentials.endpoint, {
        method: "POST",
        headers: {
          "content-type": "text/xml; charset=utf-8",
          soapaction: `"${SERVICE_NS}${CONTRACT}/${operation}"`,
        },
        body: envelope(credentials, operation, request, now()),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
    } catch (error) {
      throw new EFacturaNoAnswer(`e-Factura ${operation}: no answer`, { cause: error });
    }
    const body = await response.text().catch(() => "");
    if (body.length > MAX_RESPONSE_CHARS) {
      throw new EFacturaNoAnswer(`e-Factura ${operation}: answer too large`);
    }
    if (!response.ok) {
      throw new EFacturaNoAnswer(`e-Factura ${operation}: HTTP ${response.status}`);
    }
    const parsed = parser.parse(body) as unknown;
    for (const node of walk(parsed)) {
      if ("Fault" in node) throw new EFacturaNoAnswer(`e-Factura ${operation}: SOAP fault`);
    }
    return parsed;
  }

  return {
    mode: "soap" as const,
    async post(xml: string, requestId: string): Promise<PostResult> {
      const parsed = await call("PostInvoices", {
        RequestId: requestId,
        InvoicesXml: xml,
        ActorRole: SUPPLIER,
        InvoicesXmlStatus: UNSIGNED,
      });
      for (const node of walk(parsed)) {
        const status = text(node.Status);
        if (status === undefined || !("TotalInvoices" in node || "ErrorMessage" in node)) continue;
        if (Number(status) === REQUEST_ERROR) {
          return { accepted: false, message: (text(node.ErrorMessage) ?? "error").slice(0, 300) };
        }
        return { accepted: true };
      }
      throw new EFacturaNoAnswer("e-Factura PostInvoices: unreadable answer");
    },
    async findByExternalIds(ids: readonly string[]) {
      const found: (Ref & { externalId: string; status: number })[] = [];
      for (const id of ids) {
        const parsed = await call("SearchInvoices", {
          RequestId: newRequestId(),
          ActorRole: SUPPLIER,
          Parameters: { APIeInvoiceId: id },
        });
        for (const node of walk(parsed)) {
          const seria = text(node.Seria);
          const number = text(node.Number);
          const status = text(node.InvoiceStatus ?? node.Status);
          if (seria && number && status !== undefined) {
            found.push({ externalId: id, seria, number, status: Number(status) });
            break;
          }
        }
      }
      return found;
    },
    async getStatuses(refs: readonly Ref[]) {
      const out: (Ref & { status: number })[] = [];
      for (const ref of refs) {
        const parsed = await call("GetInvoicesStatus", {
          RequestId: newRequestId(),
          Seria: ref.seria,
          Number: ref.number,
        });
        for (const node of walk(parsed)) {
          const status = text(node.InvoiceStatus ?? node.Status);
          if (status !== undefined && ("Seria" in node || "InvoiceStatus" in node)) {
            out.push({ ...ref, status: Number(status) });
            break;
          }
        }
      }
      return out;
    },
  };
}
