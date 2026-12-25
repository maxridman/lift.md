/**
 * Signatures (ADR-065, Max 2026-12-13): a Global Admin sets one per address,
 * for each person and each shared inbox, and it goes under every message sent
 * from that address. The company signature, with {name}, {email} and {phone},
 * serves every address without its own.
 */
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Forbidden, ValidationFailed } from "@/platform/problem";

import * as mq from "../db/mailboxes";
import * as q from "../db/signatures";
import { fillSignature, recipientAddress, type SignatureValues } from "../engine/compose";
import { type MailboxKind, MAX_SIGNATURE_BYTES } from "../engine/model";
import { capBytes, storable } from "../engine/rules";
import type { StaffContacts } from "../ports";
import { authorizeAny, readableMailboxes } from "./access";
import { sanitizeSignatureHtml } from "./html";

const ENTITY = "mail_signature";
/** Filled and cleaned HTML may grow a little past its source (the column takes 64 KB). */
const MAX_FILLED_BYTES = 64 * 1024;

/** A signature's source as the HTML that is sent, or null when nothing is left of it. */
export function renderSignature(source: string, values: SignatureValues): string | null {
  const html = sanitizeSignatureHtml(fillSignature(source, values)).trim();
  if (Buffer.byteLength(html, "utf8") <= MAX_FILLED_BYTES) return html === "" ? null : html;
  // Cleaned again, so a cut never leaves a tag open.
  return capBytes(sanitizeSignatureHtml(capBytes(html, MAX_SIGNATURE_BYTES)), MAX_FILLED_BYTES);
}

/** What stands behind {name}, {email} and {phone} for an address. */
export async function signatureValues(
  db: DbExecutor,
  ctx: ActorContext,
  contacts: Pick<StaffContacts, "own">,
  m: Pick<mq.MailboxRow, "kind" | "address" | "displayName">,
): Promise<SignatureValues> {
  if (m.kind === "shared") {
    return { name: m.displayName ?? m.address, email: m.address, phone: null };
  }
  const own = await contacts.own(db, ctx);
  return { name: own?.name ?? m.address, email: m.address, phone: own?.phone ?? null };
}

/** The signature that goes under a mailbox's messages now, or null when none is set. */
export async function signatureOf(
  db: DbExecutor,
  address: string,
  values: SignatureValues,
): Promise<string | null> {
  const source =
    (await q.selectAddressSignature(db, address)) ?? (await q.selectCompanySignature(db));
  return source ? renderSignature(source, values) : null;
}

export interface MySignature {
  mailboxId: string;
  html: string | null;
}

/** The signatures of the mailboxes this user reads, to show (read-only) under Mail Accounts. */
export async function listMySignatures(
  db: Db,
  ctx: ActorContext,
  deps: { contacts: Pick<StaffContacts, "own"> },
): Promise<MySignature[]> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  const out: MySignature[] = [];
  for (const m of await readableMailboxes(db, ctx)) {
    const values = await signatureValues(db, ctx, deps.contacts, m);
    out.push({ mailboxId: m.id, html: await signatureOf(db, m.address, values) });
  }
  return out;
}

const previewSchema = z.object({
  body: z.string().max(MAX_SIGNATURE_BYTES),
  name: z.string().max(200),
  email: z.string().max(320),
  phone: z.string().max(40).nullable(),
});

/** The signature as recipients would see it, before it is saved. */
export function previewSignature(
  ctx: ActorContext,
  input: z.input<typeof previewSchema>,
): { html: string | null } {
  authorize(ctx, "mail.signature.manage");
  const { body, ...values } = previewSchema.parse(input);
  return { html: renderSignature(storable(body), values) };
}
export { previewSchema as previewSignatureSchema };

export interface AddressSignature {
  address: string;
  name: string;
  phone: string | null;
  kind: MailboxKind;
  /** This address's own signature, or null when it uses the company one. */
  own: string | null;
  /** What goes under its messages now. */
  html: string | null;
}

export interface SignatureBook {
  company: string | null;
  addresses: AddressSignature[];
}

/** Every address that can send, with its signature (Administration > Signatures). */
export async function listSignatures(
  db: Db,
  ctx: ActorContext,
  deps: { contacts: Pick<StaffContacts, "all"> },
): Promise<SignatureBook> {
  authorize(ctx, "mail.signature.manage");
  const [company, own, people, shared] = await Promise.all([
    q.selectCompanySignature(db),
    q.selectAddressSignatures(db),
    deps.contacts.all(db, ctx),
    mq.selectSharedMailboxes(db),
  ]);
  const inboxes = shared.map((m) => ({
    kind: "shared" as const,
    address: m.address.toLowerCase(),
    name: m.displayName ?? m.address,
    phone: null,
  }));
  const taken = new Set(inboxes.map((i) => i.address));
  const staff = people
    .filter((p) => !taken.has(p.email))
    .map((p) => ({
      kind: "personal" as const,
      address: p.email,
      name: p.name,
      phone: p.phone,
    }));
  return {
    company,
    addresses: [...inboxes, ...staff].map((a) => {
      const mine = own.get(a.address) ?? null;
      const source = mine ?? company;
      return {
        ...a,
        own: mine,
        html: source
          ? renderSignature(source, { name: a.name, email: a.address, phone: a.phone })
          : null,
      };
    }),
  };
}

export const saveSignatureSchema = z.object({
  /** null is the company signature. */
  address: z.string().max(320).nullable(),
  body: z
    .string()
    .max(MAX_SIGNATURE_BYTES)
    .transform((b) => storable(b).trim())
    .refine((b) => Buffer.byteLength(b, "utf8") <= MAX_SIGNATURE_BYTES, { message: "too_long" }),
});

/** Sets the company signature or one address's own. An empty text removes it. */
export async function saveSignature(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof saveSignatureSchema>,
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, "mail.signature.manage");
  if (ctx.kind !== "user") throw new Forbidden("mail.signature.manage");
  const data = saveSignatureSchema.parse(input);
  const address = data.address === null ? null : recipientAddress(data.address);
  if (data.address !== null && !address) {
    throw new ValidationFailed([{ path: "address", code: "invalid" }]);
  }
  const by = { updatedBy: ctx.userId, updatedAt: (deps.now ?? (() => new Date()))() };
  await db.transaction(async (tx) => {
    if (address === null) await q.upsertCompanySignature(tx, { html: data.body, ...by });
    else if (data.body === "") await q.deleteAddressSignature(tx, address);
    else await q.upsertAddressSignature(tx, address, { body: data.body, ...by });
    await recordAudit(tx, ctx, {
      action: data.body === "" ? "mail.signature.remove" : "mail.signature.set",
      entityType: ENTITY,
      // No id of its own, and an address is personal data: the audit says which kind changed.
      entityId: address === null ? "company" : "address",
      before: null,
      after: { bytes: Buffer.byteLength(data.body, "utf8") },
    });
  });
}
