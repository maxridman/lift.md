import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import {
  clearPrimary,
  countActiveContracts,
  insertBankAccount,
  insertClient,
  insertContact,
  selectBankAccount,
  selectBankAccounts,
  selectClient,
  selectContact,
  updateBankAccountRow,
  updateClientRow,
  updateContactRow,
} from "../db/register";
import { checkIdno, type IdnoCheck } from "../engine/identifiers";
import {
  addBankAccountSchema,
  addContactSchema,
  archiveSchema,
  bankAccountIdSchema,
  contactIdSchema,
  createClientFormSchema,
  updateClientSchema,
  updateContactSchema,
} from "../schemas";
import { actingUserId, type Deps, mapConflicts, nowOf } from "./common";

/**
 * Clients, their bank accounts and contacts (docs/DATABASE.md section 3).
 * Every function needs `register.client.write`; every change is audited in
 * the same transaction. Clients are archived, never deleted. Contacts are
 * personal data: their phone and email stay out of the audit log.
 */
const WRITE = "register.client.write" satisfies PermissionCode;

/** The contact position given to a company's administrator from the state register. */
export const ADMINISTRATOR_POSITION = "Administrator";

export interface ClientWriteResult {
  id: string;
  idnoCheck: IdnoCheck | null;
  /** "idno_check_digit": saved, but the IDNO's check digit doesn't match (OQ-07). */
  warnings: "idno_check_digit"[];
}

function idnoWarnings(idno: string | null) {
  const idnoCheck = idno ? checkIdno(idno) : null;
  return {
    idnoCheck,
    warnings: idnoCheck === "check_digit_mismatch" ? (["idno_check_digit"] as const).slice() : [],
  };
}

function auditedClient(c: {
  legalName: string;
  shortName: string | null;
  legalForm: string | null;
  idno: string | null;
  vatPayerCode: string | null;
  legalAddress: string;
  documentLocale: string;
  externalRef: string | null;
}) {
  return {
    legalName: c.legalName,
    shortName: c.shortName,
    legalForm: c.legalForm,
    idno: c.idno,
    vatPayerCode: c.vatPayerCode,
    legalAddress: c.legalAddress,
    documentLocale: c.documentLocale,
    externalRef: c.externalRef,
  };
}

export async function createClient(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof createClientFormSchema>,
  deps: Deps = {},
): Promise<ClientWriteResult> {
  authorize(ctx, WRITE);
  const { administrator, ...data } = createClientFormSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  const id = newId();
  const now = nowOf(deps);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      await insertClient(tx, {
        id,
        ...data,
        createdAt: now,
        updatedAt: now,
        createdBy: by,
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "register.client.create",
        entityType: "client",
        entityId: id,
        after: auditedClient(data),
      });
      // Picked from the state register: its administrator becomes a contact.
      if (administrator && administrator.length >= 2) {
        const contact = {
          fullName: administrator,
          position: ADMINISTRATOR_POSITION,
          phone: null,
          email: null,
          receivesDocuments: false,
        };
        const contactId = newId();
        await insertContact(tx, { id: contactId, clientId: id, ...contact });
        await recordAudit(tx, ctx, {
          action: "register.contact.add",
          entityType: "contact",
          entityId: contactId,
          after: { clientId: id, ...auditedContact(contact) },
        });
      }
      await emit(tx, ctx, {
        type: "register.client.created.v1",
        aggregateType: "client",
        aggregateId: id,
        payload: { clientId: id },
      });
    }),
  );
  return { id, ...idnoWarnings(data.idno) };
}

export async function updateClient(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateClientSchema>,
  deps: Deps = {},
  /** Added to the audit `after`, e.g. where the values came from (never from the browser). */
  auditExtra: Record<string, unknown> = {},
): Promise<ClientWriteResult> {
  authorize(ctx, WRITE);
  const { clientId, expectedUpdatedAt, ...data } = updateClientSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      const before = await selectClient(tx, clientId, true);
      if (!before) throw new NotFound();
      if (
        expectedUpdatedAt !== undefined &&
        before.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()
      ) {
        throw new Conflict("stale_client");
      }
      await updateClientRow(tx, clientId, { ...data, updatedAt: nowOf(deps), updatedBy: by });
      await recordAudit(tx, ctx, {
        action: "register.client.update",
        entityType: "client",
        entityId: clientId,
        before: auditedClient(before),
        after: { ...auditedClient(data), ...auditExtra },
      });
    }),
  );
  return { id: clientId, ...idnoWarnings(data.idno) };
}

/** Archives a client without running contracts; the reason is audited. */
export async function archiveClient(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof archiveSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const { id, reason } = archiveSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  await db.transaction(async (tx) => {
    const row = await selectClient(tx, id, true);
    if (!row) throw new NotFound();
    if (row.archivedAt) throw new Conflict("already_archived");
    if ((await countActiveContracts(tx, id)) > 0) throw new Conflict("has_active_contracts");
    const now = nowOf(deps);
    await updateClientRow(tx, id, { archivedAt: now, updatedAt: now, updatedBy: by });
    await recordAudit(tx, ctx, {
      action: "register.client.archive",
      entityType: "client",
      entityId: id,
      after: { reason },
    });
  });
}

export async function liveClient(tx: DbExecutor, id: string) {
  const row = await selectClient(tx, id, true);
  if (!row) throw new NotFound();
  if (row.archivedAt) throw new Conflict("client_archived");
  return row;
}

/** Adds an IBAN. The first account, or one marked primary, becomes the primary one. */
export async function addBankAccount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addBankAccountSchema>,
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = addBankAccountSchema.parse(input);
  const id = newId();
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      await liveClient(tx, data.clientId);
      const existing = await selectBankAccounts(tx, data.clientId);
      const isPrimary = data.isPrimary || existing.length === 0;
      if (isPrimary) await clearPrimary(tx, data.clientId);
      await insertBankAccount(tx, { id, ...data, isPrimary });
      await recordAudit(tx, ctx, {
        action: "register.bank_account.add",
        entityType: "bank_account",
        entityId: id,
        after: { clientId: data.clientId, iban: data.iban, bankBic: data.bankBic, isPrimary },
      });
    }),
  );
  return { id };
}

export async function setPrimaryBankAccount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof bankAccountIdSchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const { bankAccountId } = bankAccountIdSchema.parse(input);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      // Lock order everywhere: client, then its accounts.
      const peek = await selectBankAccount(tx, bankAccountId, false);
      if (!peek) throw new NotFound();
      await liveClient(tx, peek.clientId);
      const account = await selectBankAccount(tx, bankAccountId);
      if (!account || account.archivedAt) throw new NotFound();
      if (account.isPrimary) return;
      await clearPrimary(tx, account.clientId);
      await updateBankAccountRow(tx, bankAccountId, { isPrimary: true });
      await recordAudit(tx, ctx, {
        action: "register.bank_account.set_primary",
        entityType: "bank_account",
        entityId: bankAccountId,
        after: { clientId: account.clientId, iban: account.iban },
      });
    }),
  );
}

export async function archiveBankAccount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof bankAccountIdSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const { bankAccountId } = bankAccountIdSchema.parse(input);
  await db.transaction(async (tx) => {
    const peek = await selectBankAccount(tx, bankAccountId, false);
    if (!peek) throw new NotFound();
    await selectClient(tx, peek.clientId, true);
    const account = await selectBankAccount(tx, bankAccountId);
    if (!account || account.archivedAt) throw new NotFound();
    // Archiving the primary account leaves the client without one until another is chosen.
    await updateBankAccountRow(tx, bankAccountId, { archivedAt: nowOf(deps), isPrimary: false });
    await recordAudit(tx, ctx, {
      action: "register.bank_account.archive",
      entityType: "bank_account",
      entityId: bankAccountId,
      before: { clientId: account.clientId, iban: account.iban, isPrimary: account.isPrimary },
    });
  });
}

function auditedContact(c: {
  fullName: string;
  position: string | null;
  phone: string | null;
  email: string | null;
  receivesDocuments: boolean;
}) {
  return {
    fullName: c.fullName,
    position: c.position,
    phone: Boolean(c.phone),
    email: Boolean(c.email),
    receivesDocuments: c.receivesDocuments,
  };
}

export async function addContact(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addContactSchema>,
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = addContactSchema.parse(input);
  const id = newId();
  await db.transaction(async (tx) => {
    await liveClient(tx, data.clientId);
    await insertContact(tx, { id, ...data });
    await recordAudit(tx, ctx, {
      action: "register.contact.add",
      entityType: "contact",
      entityId: id,
      after: { clientId: data.clientId, ...auditedContact(data) },
    });
  });
  return { id };
}

export async function updateContact(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateContactSchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const { contactId, ...data } = updateContactSchema.parse(input);
  await db.transaction(async (tx) => {
    const before = await selectContact(tx, contactId);
    if (!before || before.archivedAt) throw new NotFound();
    await updateContactRow(tx, contactId, data);
    await recordAudit(tx, ctx, {
      action: "register.contact.update",
      entityType: "contact",
      entityId: contactId,
      before: auditedContact(before),
      after: {
        ...auditedContact(data),
        phoneChanged: before.phone !== data.phone,
        emailChanged: (before.email ?? null) !== data.email,
      },
    });
  });
}

export async function archiveContact(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof contactIdSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const { contactId } = contactIdSchema.parse(input);
  await db.transaction(async (tx) => {
    const before = await selectContact(tx, contactId);
    if (!before || before.archivedAt) throw new NotFound();
    await updateContactRow(tx, contactId, { archivedAt: nowOf(deps) });
    await recordAudit(tx, ctx, {
      action: "register.contact.archive",
      entityType: "contact",
      entityId: contactId,
      before: auditedContact(before),
    });
  });
}
