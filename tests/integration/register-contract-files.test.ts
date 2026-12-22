import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  attachContractFiles,
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  getBillableUnits,
  getClient,
  listClientTable,
  listElevatorTable,
  listClientContractFiles,
  listContractFiles,
  previewContractFiles,
  removeContractFile,
  setContractSignedCopy,
  setMonthlyFee,
} from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { openPeriods } from "../factories/billing";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Contract files (ADR-101, plan contract-files.plan.md): office roles read
 * them, admin/accounting/management add, mark and remove them, at most one
 * live signed copy per contract, every change audited on the contract.
 */
describeWithDb("register: contract files", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let office: UserActor;
  let clerk: UserActor;
  let reader: UserActor;
  let technician: UserActor;

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  async function contract(number = `${Math.floor(Math.random() * 1e6)}/1`) {
    const { id: clientId } = await createClient(db, office, {
      legalName: `Asociația ${newId().slice(-6)}`,
      legalAddress: "str. Ismail 5, Chișinău",
    });
    const { id } = await createContract(db, office, {
      clientId,
      number,
      signedOn: "2026-01-10",
      validFrom: "2026-01-01",
      validUntil: null,
      idleFeePolicy: "pro_rata_calendar_days",
    });
    return { id, clientId, number };
  }

  async function upload(
    by: UserActor,
    name = "708 - contract.pdf",
    { owner = "contracts", status = "verified" } = {},
  ) {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`${owner}/${id}`}, ${name}, 'application/pdf', 10, ${"c".repeat(64)}, ${owner}, ${by.userId}, ${status}, 'clean')`);
    return id;
  }

  async function audits(contractId: string) {
    const { rows } = await db.execute<{ action: string; before: unknown; after: unknown }>(
      sql`SELECT action, before, after FROM audit.audit_log
           WHERE entity_id = ${contractId} AND action LIKE 'register.contract.file.%' ORDER BY id`,
    );
    return rows;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    office = actor(await createUser(db, { role: "admin" }), "admin", PERMISSION_CODES);
    clerk = actor(await createUser(db, { role: "accounting" }), "accounting", [
      "register.read",
      "register.contract.files.read",
      "register.contract.files",
    ]);
    reader = actor(await createUser(db, { role: "sales" }), "sales", [
      "register.read",
      "register.contract.files.read",
    ]);
    technician = actor(await createUser(db, { role: "technician" }), "technician", [
      "register.read",
    ]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("attaches files, lists the signed copy first and audits each file", async () => {
    const c = await contract();
    const word = await upload(clerk, "708 - contract.docx");
    const signed = await upload(clerk, "708 - semnat.pdf");
    await attachContractFiles(db, clerk, {
      contractId: c.id,
      files: [{ fileId: word }, { fileId: signed, signedCopy: true }],
    });

    const files = await listContractFiles(db, reader, c.id);
    expect(files.map((f) => [f.name, f.signedCopy])).toEqual([
      ["708 - semnat.pdf", true],
      ["708 - contract.docx", false],
    ]);
    expect((await listClientContractFiles(db, reader, c.clientId)).map((f) => f.fileId)).toEqual(
      files.map((f) => f.fileId),
    );
    expect(await audits(c.id)).toEqual([
      {
        action: "register.contract.file.add",
        before: null,
        after: { fileId: word, signedCopy: false },
      },
      {
        action: "register.contract.file.add",
        before: null,
        after: { fileId: signed, signedCopy: true },
      },
    ]);
  });

  it("keeps one live signed copy: a new one replaces the old, both audited", async () => {
    const c = await contract();
    const first = await upload(clerk);
    const second = await upload(clerk);
    await attachContractFiles(db, clerk, {
      contractId: c.id,
      files: [{ fileId: first, signedCopy: true }],
    });
    await attachContractFiles(db, clerk, { contractId: c.id, files: [{ fileId: second }] });

    await setContractSignedCopy(db, clerk, { contractId: c.id, fileId: second, signed: true });
    const files = await listContractFiles(db, reader, c.id);
    expect(files.filter((f) => f.signedCopy).map((f) => f.fileId)).toEqual([second]);

    const log = (await audits(c.id)).filter((a) => a.action === "register.contract.file.signed");
    expect(log).toEqual([
      {
        action: "register.contract.file.signed",
        before: { fileId: first, signedCopy: true },
        after: { fileId: first, signedCopy: false },
      },
      {
        action: "register.contract.file.signed",
        before: { fileId: second, signedCopy: false },
        after: { fileId: second, signedCopy: true },
      },
    ]);
  });

  it("refuses a second live signed copy at the database", async () => {
    const c = await contract();
    const a = await upload(clerk);
    const b = await upload(clerk);
    await attachContractFiles(db, clerk, {
      contractId: c.id,
      files: [{ fileId: a, signedCopy: true }],
    });
    await attachContractFiles(db, clerk, { contractId: c.id, files: [{ fileId: b }] });
    await expect(
      db.execute(sql`UPDATE register.contract_file SET is_signed_copy = true WHERE file_id = ${b}`),
    ).rejects.toMatchObject({ cause: { constraint: "contract_file_one_signed_uq" } });
  });

  it("removes a file softly with an audit row", async () => {
    const c = await contract();
    const file = await upload(clerk);
    await attachContractFiles(db, clerk, {
      contractId: c.id,
      files: [{ fileId: file, signedCopy: true }],
    });
    await removeContractFile(db, clerk, { contractId: c.id, fileId: file });
    expect(await listContractFiles(db, reader, c.id)).toEqual([]);
    expect((await audits(c.id)).at(-1)).toEqual({
      action: "register.contract.file.remove",
      before: { fileId: file, signedCopy: true },
      after: null,
    });
    await expect(
      removeContractFile(db, clerk, { contractId: c.id, fileId: file }),
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it("refuses readers, field roles and outsiders", async () => {
    const c = await contract();
    const file = await upload(reader);
    await expect(
      attachContractFiles(db, reader, { contractId: c.id, files: [{ fileId: file }] }),
    ).rejects.toThrow(Forbidden);
    await expect(listContractFiles(db, technician, c.id)).rejects.toThrow(Forbidden);
    await expect(listClientContractFiles(db, technician, c.clientId)).rejects.toThrow(Forbidden);
    await expect(previewContractFiles(db, reader, { names: [] })).rejects.toThrow(Forbidden);
    await expect(
      setContractSignedCopy(db, reader, { contractId: c.id, fileId: file, signed: true }),
    ).rejects.toThrow(Forbidden);
    await expect(
      removeContractFile(db, reader, { contractId: c.id, fileId: file }),
    ).rejects.toThrow(Forbidden);
  });

  it("refuses another user's file, another module's file, a rejected one and a reused one", async () => {
    const c = await contract();
    const other = await contract();
    const used = await upload(clerk);
    await attachContractFiles(db, clerk, { contractId: other.id, files: [{ fileId: used }] });
    for (const fileId of [
      await upload(office),
      await upload(clerk, "x.pdf", { owner: "liftphoto" }),
      await upload(clerk, "x.pdf", { status: "rejected" }),
      used,
    ]) {
      await expect(
        attachContractFiles(db, clerk, { contractId: c.id, files: [{ fileId }] }),
      ).rejects.toThrow();
    }
    expect(await listContractFiles(db, reader, c.id)).toEqual([]);
    expect(await audits(c.id)).toEqual([]);
  });

  it("refuses a file that is still being checked, so the orange marker never clears without a listed file", async () => {
    const c = await contract();
    const pending = await upload(clerk, "708 - semnat.pdf", { status: "pending" });
    await expect(
      attachContractFiles(db, clerk, { contractId: c.id, files: [{ fileId: pending }] }),
    ).rejects.toMatchObject({ status: 409, code: "contract_file_not_ready" });
    expect(await audits(c.id)).toEqual([]);
  });

  it("answers not found for an unknown contract", async () => {
    const file = await upload(clerk);
    await expect(
      attachContractFiles(db, clerk, { contractId: newId(), files: [{ fileId: file }] }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(listContractFiles(db, reader, newId())).rejects.toMatchObject({ status: 404 });
  });

  it("previews a bulk drop against the contracts and their files", async () => {
    const number = `${Math.floor(Math.random() * 1e6)}/2`;
    const c = await contract(number);
    const key = number.replace("/", "_");
    const file = await upload(clerk, `${key} - vechi.pdf`);
    await attachContractFiles(db, clerk, { contractId: c.id, files: [{ fileId: file }] });

    const preview = await previewContractFiles(db, clerk, {
      names: [`${key} - vechi.pdf`, `${key} - semnat.pdf`, "999999999 - nimic.pdf", "fara.pdf"],
    });
    expect(preview.rows.map((r) => [r.status, r.contractNumber, r.signedCopy])).toEqual([
      ["already_attached", number, false],
      ["matched", number, true],
      ["unknown_number", null, false],
      ["no_number", null, false],
    ]);
    expect(preview.contracts).toBe(1);
  });

  it("never bills a draft contract (the four 2026 contracts not in the acts)", async () => {
    async function billedContract() {
      const c = await contract();
      const { id: buildingId } = await createBuilding(db, office, {
        clientId: c.clientId,
        type: "residential",
        addressLine: "str. Ismail 5",
      });
      const { id: elevatorId } = await createElevator(db, office, { buildingId, entrance: "1" });
      const unit = await attachElevatorToContract(
        db,
        office,
        { contractId: c.id, elevatorId, coverageFrom: "2026-01-01" },
        openPeriods,
      );
      await setMonthlyFee(
        db,
        office,
        { contractUnitId: unit.id, fromMonth: "2026-01", monthlyFeeBani: 150_000 },
        openPeriods,
      );
      return c.id;
    }
    const active = await billedContract();
    const draft = await billedContract();
    await db.execute(sql`UPDATE register.contract SET status = 'draft' WHERE id = ${draft}`);

    const billed = await getBillableUnits(db, office, {
      month: "2026-11",
      contractIds: [active, draft],
    });
    expect(billed.map((b) => b.id)).toEqual([active]);
  });

  it("marks clients and elevators orange until the contract has a file, and drafts as not in the acts", async () => {
    const c = await contract();
    const name = (await getClient(db, office, c.clientId)).legalName;
    const { id: buildingId } = await createBuilding(db, office, {
      clientId: c.clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
    });
    const { id: elevatorId } = await createElevator(db, office, { buildingId, entrance: "1" });
    await attachElevatorToContract(
      db,
      office,
      { contractId: c.id, elevatorId, coverageFrom: "2026-01-01" },
      openPeriods,
    );
    const clientRow = async (paperwork?: "no_file" | "not_in_acts") =>
      (await listClientTable(db, reader, { q: name, paperwork })).rows.find(
        (r) => r.id === c.clientId,
      );
    const liftRow = async (paperwork?: "no_file" | "not_in_acts") =>
      (await listElevatorTable(db, reader, { q: name, paperwork })).rows.find(
        (r) => r.id === elevatorId,
      );

    expect(await clientRow()).toMatchObject({ contractFileMissing: true, draftContract: false });
    expect(await clientRow("no_file")).toBeDefined();
    expect(await liftRow("no_file")).toMatchObject({ contractFileMissing: true });
    expect(await liftRow("not_in_acts")).toBeUndefined();

    await attachContractFiles(db, clerk, {
      contractId: c.id,
      files: [{ fileId: await upload(clerk) }],
    });
    expect(await clientRow("no_file")).toBeUndefined();
    expect(await liftRow("no_file")).toBeUndefined();
    expect(await liftRow()).toMatchObject({ contractFileMissing: false, draftContract: false });

    await db.execute(sql`UPDATE register.contract SET status = 'draft' WHERE id = ${c.id}`);
    expect(await clientRow("not_in_acts")).toMatchObject({ draftContract: true });
    expect(await liftRow("not_in_acts")).toMatchObject({ draftContract: true });
  });
});
