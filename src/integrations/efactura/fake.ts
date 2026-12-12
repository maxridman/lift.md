import { XMLParser } from "fast-xml-parser";

/**
 * In-memory e-Factura for tests and the demo (ADR-054). Like the real
 * service, posting the same invoice twice makes two drafts, so a test can
 * prove the worker never does. `script` scripts the next posts:
 * `timeout_after` creates the drafts and then loses the answer,
 * `timeout_before` loses the request, `reject` refuses the batch.
 * A draft becomes "signed by supplier" on its `signAfterChecks`-th status check.
 */
/** e-Factura InvoiceStatus codes used here (SFS guide). */
const DRAFT = 0;
const SIGNED_BY_SUPPLIER = 1;
const REFUSED_BY_BUYER = 2;

interface Ref {
  seria: string;
  number: string;
}
interface Draft extends Ref {
  externalId: string;
  status: number;
}

export type FakeStep = "ok" | "timeout_after" | "timeout_before" | "reject";

/** Matches the billing `EFacturaGateway` port structurally. */
export interface FakeEFactura {
  readonly mode: "fake";
  post(
    xml: string,
    requestId?: string,
  ): Promise<{ accepted: true } | { accepted: false; message: string }>;
  findByExternalIds(ids: readonly string[]): Promise<Draft[]>;
  getStatuses(refs: readonly Ref[]): Promise<(Ref & { status: number })[]>;
  readonly drafts: readonly Draft[];
  script: FakeStep[];
  posts: number;
  /** Simulates the buyer refusing the invoice. */
  refuse(externalId: string): void;
}

const parser = new XMLParser({ isArray: (name) => name === "Document" });

export function createFakeEFactura(options: { signAfterChecks?: number } = {}): FakeEFactura {
  const drafts: Draft[] = [];
  const checks = new Map<string, number>();
  let next = 1;
  const key = (r: Ref) => `${r.seria}/${r.number}`;
  const signAfter = options.signAfterChecks ?? 1;

  const fake: FakeEFactura = {
    mode: "fake",
    drafts,
    script: [],
    posts: 0,
    refuse(externalId) {
      for (const d of drafts) if (d.externalId === externalId) d.status = REFUSED_BY_BUYER;
    },
    async post(xml: string) {
      fake.posts += 1;
      const step = fake.script.shift() ?? "ok";
      if (step === "timeout_before") throw new Error("fake: request lost");
      if (step === "reject") return { accepted: false as const, message: "fake: XML incorect" };
      const doc = parser.parse(xml) as {
        Documents?: { Document?: { AdditionalInformation?: { id?: string } }[] };
      };
      for (const d of doc.Documents?.Document ?? []) {
        const externalId = d.AdditionalInformation?.id;
        if (!externalId) return { accepted: false as const, message: "fake: missing id" };
        drafts.push({
          externalId: String(externalId),
          seria: "FAK",
          number: String(next++).padStart(7, "0"),
          status: DRAFT,
        });
      }
      if (step === "timeout_after") throw new Error("fake: answer lost");
      return { accepted: true as const };
    },
    async findByExternalIds(ids) {
      const wanted = new Set(ids);
      return drafts.filter((d) => wanted.has(d.externalId)).map((d) => ({ ...d }));
    },
    async getStatuses(refs) {
      const out: (Ref & { status: number })[] = [];
      for (const ref of refs) {
        const draft = drafts.find((d) => key(d) === key(ref));
        if (!draft) continue;
        const seen = (checks.get(key(ref)) ?? 0) + 1;
        checks.set(key(ref), seen);
        if (draft.status === DRAFT && seen >= signAfter) {
          draft.status = SIGNED_BY_SUPPLIER;
        }
        out.push({ seria: draft.seria, number: draft.number, status: draft.status });
      }
      return out;
    },
  };
  return fake;
}
