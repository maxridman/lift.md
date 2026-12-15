import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createFakeSms } from "../../src/integrations/smsmd/fake";
import { createFakeMailer } from "../../src/integrations/smtp/fake";
import {
  addReceivable,
  listReceivableTypes,
  saveCompanyProfile,
  sendDebtorReminders,
} from "../../src/modules/billing";
import { syncCatalog } from "../../src/modules/identity";
import {
  createClientTemplate,
  deliver,
  listClientMessages,
  listClientTemplates,
  saveSmsSettings,
  updateClientTemplate,
} from "../../src/modules/notifications";
import { addContact, createClient, moldovanE164 } from "../../src/modules/register";
import {
  CONTRACT_REGISTERED,
  listPaymentNotices,
  markMilestonesDueFor,
  postponePaymentNotice,
  registerContract,
  sendPaymentNotice,
} from "../../src/modules/sales";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { approvedOffer } from "../factories/sales";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const box = createSecretBox(new Map([[1, randomBytes(32)]]));

/**
 * CRM revision 2 PR H2 (ADR-086): client message templates, debtor
 * reminders, payment notices with Now / Not now, the log and the worker.
 */
describeWithDb("messages to clients", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const now = new Date("2026-12-14T09:00:00Z");
  const deps = { now: () => now };

  function actor(permissions: readonly PermissionCode[]): UserActor {
    return { ...admin, permissions: new Set(permissions), requestId: newId() };
  }

  const randomIdno = () =>
    `10${Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("")}`;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "global_admin" }),
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    await saveCompanyProfile(db, admin, {
      legalName: "SRL „Test Lift”",
      idno: "1003600000001",
      vatCode: "0300001",
      officeAddress: "mun. Chișinău, str. Test 1",
      legalAddress: "mun. Chișinău, str. Test 2",
      phone: "022 00-00-00",
      email: "office@example.test",
      website: "example.test",
      signerName: "Test S.",
    });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function template(purpose: "debtor_reminder" | "payment_notice" | "stage_notice") {
    return (
      await createClientTemplate(
        db,
        admin,
        {
          name: `${purpose} ${newId().slice(-6)}`,
          purpose,
          channel: "both",
          subjectRo: "Plată {reference}",
          bodyRo: "Stimate {client}, aveți de achitat {amount} până la {dueDate}. {company}",
          bodyRu: "Уважаемый {client}, к оплате {amount} до {dueDate}. {company}",
        },
        deps,
      )
    ).id;
  }

  it("reads Moldovan phone numbers as written in the register", () => {
    expect(moldovanE164("069 123 456")).toBe("+37369123456");
    expect(moldovanE164("+373 (69) 12-34-56")).toBe("+37369123456");
    expect(moldovanE164("37322000000")).toBe("+37322000000");
    expect(moldovanE164("0040 721 000 000")).toBe("+40721000000");
    expect(moldovanE164("123")).toBeNull();
    expect(moldovanE164(null)).toBeNull();
  });

  it("keeps templates for those who manage them and refuses unknown fields", async () => {
    const accountant = actor(["notifications.client.send", "billing.read"]);
    await expect(
      createClientTemplate(
        db,
        accountant,
        { name: "X", purpose: "debtor_reminder", channel: "sms", bodyRo: "a", bodyRu: "b" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      createClientTemplate(
        db,
        admin,
        { name: "X", purpose: "debtor_reminder", channel: "sms", bodyRo: "{sum}", bodyRu: "b" },
        deps,
      ),
    ).rejects.toThrow();
    await expect(
      createClientTemplate(
        db,
        admin,
        {
          name: "X",
          purpose: "debtor_reminder",
          channel: "sms",
          stage: "installation",
          bodyRo: "a",
          bodyRu: "b",
        },
        deps,
      ),
    ).rejects.toThrow();
    const id = await template("debtor_reminder");
    expect(
      (await listClientTemplates(db, accountant, { activeOnly: true })).map((t) => t.id),
    ).toContain(id);
    const [row] = (await listClientTemplates(db, admin)).filter((t) => t.id === id);
    await updateClientTemplate(db, admin, { ...row!, archived: true, version: row!.version }, deps);
    expect(
      (await listClientTemplates(db, accountant, { activeOnly: true })).map((t) => t.id),
    ).not.toContain(id);
  });

  it("reminds debtors by email and SMS, skips who owes nothing, and logs each message", async () => {
    const office = (await listReceivableTypes(db, admin)).find((t) => t.code === "office")!;
    const { id: debtor } = await createClient(db, admin, {
      legalName: `Datornic ${newId().slice(-6)} SRL`,
      legalAddress: "str. Test 3",
      idno: randomIdno(),
      documentLocale: "ru",
    });
    await addContact(db, admin, {
      clientId: debtor,
      fullName: "Ana Contabil",
      email: "ana@example.test",
      phone: "069 123 456",
      receivesDocuments: true,
    });
    await addReceivable(
      db,
      admin,
      {
        clientId: debtor,
        typeId: office.id,
        description: "Chirie",
        amountBani: 150_000,
        issueDate: "2026-11-01",
        dueDate: "2026-11-15",
      },
      deps,
    );
    const { id: clear } = await createClient(db, admin, {
      legalName: `Achitat ${newId().slice(-6)} SRL`,
      legalAddress: "str. Test 4",
      idno: randomIdno(),
      documentLocale: "ro",
    });
    const templateId = await template("debtor_reminder");

    // Without the sms.md account, SMS can't go: that client is skipped, nothing half sent.
    const noSms = await sendDebtorReminders(
      db,
      admin,
      { clientIds: [debtor, clear], templateId, channel: "both" },
      deps,
    );
    expect(noSms).toEqual({
      sent: 0,
      skipped: [
        { clientId: debtor, reason: "sms_not_set_up" },
        { clientId: clear, reason: "nothing_owed" },
      ],
    });
    await expect(
      sendDebtorReminders(
        db,
        actor(["billing.read"]),
        { clientIds: [debtor], templateId, channel: "email" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });

    await saveSmsSettings(db, admin, { token: "t".repeat(20), sender: "LIFTMD" }, { box });
    const done = await sendDebtorReminders(
      db,
      admin,
      { clientIds: [debtor], templateId, channel: "both" },
      deps,
    );
    expect(done).toEqual({ sent: 1, skipped: [] });

    const [message] = await listClientMessages(db, admin, { clientId: debtor });
    expect(message).toMatchObject({
      purpose: "debtor_reminder",
      status: "sent",
      channel: "both",
      recipients: [
        { channel: "email", to: "ana@example.test" },
        { channel: "sms", to: "+37369123456" },
      ],
    });
    expect(message!.body).toMatch(/1\s500,00/);
    expect(message!.body).toContain("15.11.2026");
    expect(message!.body).toMatch(/^Уважаемый Datornic/);

    const { rows } = await db.execute<{ id: string; channel: string }>(sql`
      SELECT id, channel FROM notifications.delivery
       WHERE related_type = 'notifications.client_message' AND related_id = ${message!.id}
       ORDER BY channel`);
    const mailer = createFakeMailer();
    const sms = createFakeSms();
    for (const r of rows) {
      await deliver(
        db,
        { mailer, box, sms: sms.factory },
        { eventId: newId(), deliveryId: r.id, retryCount: 0, retryLimit: 5 },
      );
    }
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to: "ana@example.test", text: message!.body });
    expect(sms.sent).toEqual([{ to: "+37369123456", text: message!.body, sender: "LIFTMD" }]);

    // The log can't be rewritten by the app.
    await expect(
      pool.query("SET ROLE lift_app; UPDATE notifications.client_message SET body = 'x'"),
    ).rejects.toThrow();
    await pool.query("RESET ROLE");
    await expect(
      pool.query("SET ROLE lift_app; DELETE FROM notifications.client_message"),
    ).rejects.toThrow();
    await pool.query("RESET ROLE");
  });

  it("asks for a payment notice once a milestone is due: Now sends it, Not now gives a task", async () => {
    const offer = await approvedOffer(
      db,
      { admin, seller: admin, approver: admin },
      {
        n: 7,
        now,
        type: "residential",
        milestones: (gross) => [
          { label: "Avans", amountBani: (gross * 30n) / 100n, dueKind: "signing" as const },
          {
            label: "Final",
            amountBani: gross - (gross * 30n) / 100n,
            dueKind: "stage" as const,
            dueStage: "installation" as const,
          },
        ],
      },
    );
    await addContact(db, admin, {
      clientId: offer.clientId,
      fullName: "Petru Director",
      email: "petru@example.test",
      receivesDocuments: true,
    });
    const templateId = await template("payment_notice");
    expect(await listPaymentNotices(db, admin, { contractId: offer.contractId }, deps)).toEqual([]);

    await registerContract(
      db,
      admin,
      { id: offer.contractId, number: "INST-N-1", signedOn: "2026-12-14" },
      deps,
    );
    await markMilestonesDueFor(db, admin, {
      eventId: newId(),
      type: CONTRACT_REGISTERED,
      payload: { contractId: offer.contractId },
      at: now,
    });
    const [ask] = await listPaymentNotices(db, admin, { contractId: offer.contractId }, deps);
    expect(ask).toMatchObject({ label: "Avans", state: "ask" });
    expect(
      await listPaymentNotices(
        db,
        actor(["sales.contract.read"]),
        { contractId: offer.contractId },
        deps,
      ),
    ).toEqual([]);

    const { rows: ms } = await db.execute<{ id: string; position: number }>(sql`
      SELECT id, position FROM sales.contract_milestone WHERE contract_id = ${offer.contractId} ORDER BY position`);
    await expect(
      sendPaymentNotice(db, admin, { milestoneId: ms[1]!.id, templateId, channel: "email" }, deps),
    ).rejects.toMatchObject({ code: "milestone_not_due" });
    await expect(
      sendPaymentNotice(
        db,
        admin,
        {
          milestoneId: ask!.milestoneId,
          templateId: await template("debtor_reminder"),
          channel: "email",
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: "template_wrong_purpose" });

    const { taskId } = await postponePaymentNotice(
      db,
      admin,
      { milestoneId: ask!.milestoneId },
      deps,
    );
    const task = await db.execute<{ title: string; due_on: string; assignee_id: string }>(sql`
      SELECT title, due_on::text, assignee_id FROM tasks.task WHERE id = ${taskId}`);
    expect(task.rows[0]).toMatchObject({ due_on: "2026-12-15", assignee_id: admin.userId });
    expect(task.rows[0]!.title).toContain("Avans");
    // A second "Not now" (double click) makes no second task.
    await expect(
      postponePaymentNotice(db, admin, { milestoneId: ask!.milestoneId }, deps),
    ).rejects.toMatchObject({ code: "already_postponed" });
    expect(
      (await listPaymentNotices(db, admin, { contractId: offer.contractId }, deps))[0],
    ).toMatchObject({
      state: "postponed",
    });

    await sendPaymentNotice(
      db,
      admin,
      { milestoneId: ask!.milestoneId, templateId, channel: "email" },
      deps,
    );
    expect(
      (await listPaymentNotices(db, admin, { contractId: offer.contractId }, deps))[0],
    ).toMatchObject({
      state: "sent",
    });
    // The same notice again within minutes is a double click: refused.
    await expect(
      sendPaymentNotice(
        db,
        admin,
        { milestoneId: ask!.milestoneId, templateId, channel: "email" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "recently_sent" });
    const log = await listClientMessages(db, admin, { clientId: offer.clientId });
    expect(log.map((m) => m.status)).toEqual(["sent", "postponed"]);
    expect(log[0]!.subject).toBe("Plată Avans");
    const audit = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id IN (${log[0]!.id}, ${log[1]!.id}) ORDER BY id`);
    expect(audit.rows.map((r) => r.action)).toEqual([
      "notifications.client_message.postpone",
      "notifications.client_message.send",
    ]);
  });
});
