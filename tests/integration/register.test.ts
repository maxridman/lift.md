import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  addBankAccount,
  addElevatorSerial,
  setElevatorLinkUps,
  addContact,
  archiveBankAccount,
  archiveClient,
  archiveContact,
  attachElevatorToContract,
  cancelContractUnitEntry,
  createBuilding,
  createClient,
  createClientWithBuilding,
  createContract,
  createElevator,
  endCoverage,
  getClient,
  getContract,
  findElevatorByCode,
  getElevator,
  listClients,
  listClientTable,
  listElevators,
  listElevatorTable,
  matchElevators,
  searchRegister,
  setBuildingType,
  setMonthlyFee,
  setPrimaryBankAccount,
  terminateContract,
  updateBuilding,
  updateClient,
  updateContact,
  updateContract,
  updateElevator,
} from "../../src/modules/register";
import { ibanCheckDigits } from "../../src/modules/register/engine/identifiers";
import {
  type ActorContext,
  PERMISSION_CODES,
  type PermissionCode,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { openPeriods } from "../factories/billing";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 8 (plan row 8): the register domain. IBAN and IDNO checks, no
 * overlapping coverage or fee periods (adjacent and open-ended allowed), fees
 * start on the 1st, one primary IBAN per client, changing a building's type
 * needs its own permission, every change is audited.
 */
const iban = (account: string) => `MD${ibanCheckDigits("MD", account)}${account}`;
let counter = 0;
const uniqueIdno = () => {
  counter += 1;
  const base = String(100_000_000_000 + counter).slice(-12);
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(base[i]) * weights[i % 3]!;
  return base + String(sum % 10);
};

describeWithDb("register", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let reader: UserActor;

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "admin",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "admin" }), PERMISSION_CODES);
    reader = actor(await createUser(db, { role: "technician" }), ["register.read"]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function audits(action: string, entityId: string) {
    const { rows } = await db.execute<{ before: unknown; after: unknown }>(sql`
      SELECT before, after FROM audit.audit_log WHERE action = ${action} AND entity_id = ${entityId}
      ORDER BY occurred_at, id`);
    return rows;
  }
  async function events(type: string, aggregateId: string) {
    const { rows } = await db.execute<{ payload: Record<string, unknown> }>(sql`
      SELECT payload FROM platform.outbox WHERE event_type = ${type} AND aggregate_id = ${aggregateId}`);
    return rows;
  }
  async function sqlState(query: ReturnType<typeof sql>): Promise<string | undefined> {
    try {
      await db.execute(query);
      return undefined;
    } catch (error) {
      return (
        (error as { cause?: { code?: string }; code?: string }).cause?.code ??
        (error as { code?: string }).code
      );
    }
  }
  async function newClient(name = "Asociația Dacia 23") {
    return (
      await createClient(db, admin, {
        legalName: name,
        legalAddress: "str. Dacia 23, Chișinău",
        idno: uniqueIdno(),
      })
    ).id;
  }
  async function chain(validUntil: string | null = null) {
    const clientId = await newClient();
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "residential",
      addressLine: "str. Dacia 23",
    });
    const { id: elevatorId } = await createElevator(db, admin, { buildingId, entrance: "scara 1" });
    const { id: contractId } = await createContract(db, admin, {
      clientId,
      number: `SRV-${newId().slice(-8)}`,
      signedOn: "2026-01-10",
      validFrom: "2026-01-01",
      validUntil,
      idleFeePolicy: "pro_rata_calendar_days",
    });
    return { clientId, buildingId, elevatorId, contractId };
  }

  describe("clients", () => {
    it("creates a client with an audit row and an event, and warns on an IDNO check digit", async () => {
      const created = await createClient(db, admin, {
        legalName: "  SRL Ascensor Nord ",
        legalAddress: "bd. Ștefan cel Mare 1",
        idno: "1003 6000 1234 0",
        email: "",
        phone: "022 123 456",
      });
      expect(created.warnings).toEqual(created.idnoCheck === "ok" ? [] : ["idno_check_digit"]);
      const detail = await getClient(db, reader, created.id);
      expect(detail.legalName).toBe("SRL Ascensor Nord");
      expect(detail.idno).toBe("1003600012340");
      expect(detail.phone).toBe("022123456");
      expect(await audits("register.client.create", created.id)).toHaveLength(1);
      expect(await events("register.client.created.v1", created.id)).toHaveLength(1);

      const good = await createClient(db, admin, {
        legalName: "Good IDNO",
        legalAddress: "x",
        idno: uniqueIdno(),
      });
      expect(good.warnings).toEqual([]);
    });

    it("refuses a second client with the same IDNO on the field", async () => {
      const idno = uniqueIdno();
      await createClient(db, admin, { legalName: "One", legalAddress: "x", idno });
      await expect(
        createClient(db, admin, { legalName: "Two", legalAddress: "y", idno }),
      ).rejects.toMatchObject({
        code: "idno_taken",
        errors: [{ path: "idno", code: "idno_taken" }],
      });
    });

    it("updates and archives with audit rows; archived clients leave the default list", async () => {
      const id = await newClient("Archive Me SRL");
      await updateClient(db, admin, {
        clientId: id,
        legalName: "Archive Me SRL (old)",
        legalAddress: "str. Nouă 2",
        documentLocale: "ru",
      });
      const [update] = await audits("register.client.update", id);
      expect(update).toMatchObject({
        before: { legalName: "Archive Me SRL" },
        after: { legalName: "Archive Me SRL (old)", documentLocale: "ru" },
      });
      await archiveClient(db, admin, { id, reason: "Contract ended in 2025" });
      expect(await audits("register.client.archive", id)).toHaveLength(1);
      const active = await listClients(db, reader, { q: "Archive Me" });
      expect(active.items).toHaveLength(0);
      const archived = await listClients(db, reader, { q: "Archive Me", archived: true });
      expect(archived.items.map((c) => c.id)).toEqual([id]);
      await expect(archiveClient(db, admin, { id, reason: "again please" })).rejects.toMatchObject({
        code: "already_archived",
      });
    });

    it("pages clients with a keyset cursor, searches by name and IDNO, and clamps the limit", async () => {
      const prefix = `Paging ${newId().slice(-6)}`;
      const ids: string[] = [];
      for (const n of ["C", "A", "B", "E", "D"]) ids.push(await newClient(`${prefix} ${n}`));
      const first = await listClients(db, reader, { q: prefix, limit: 2 });
      expect(first.items.map((c) => c.legalName)).toEqual([`${prefix} A`, `${prefix} B`]);
      const second = await listClients(db, reader, {
        q: prefix,
        limit: 2,
        cursor: first.nextCursor,
      });
      expect(second.items.map((c) => c.legalName)).toEqual([`${prefix} C`, `${prefix} D`]);
      const third = await listClients(db, reader, {
        q: prefix,
        limit: 2,
        cursor: second.nextCursor,
      });
      expect(third.items.map((c) => c.legalName)).toEqual([`${prefix} E`]);
      expect(third.nextCursor).toBeNull();

      const one = await getClient(db, reader, ids[0]!);
      const byIdno = await listClients(db, reader, { q: one.idno!.slice(0, 13) });
      expect(byIdno.items.map((c) => c.id)).toEqual([ids[0]]);
      const clamped = await listClients(db, reader, { q: "", limit: 10_000 });
      expect(clamped.items.length).toBeLessThanOrEqual(200);
      await expect(listClients(db, reader, { q: "", cursor: "garbage" })).rejects.toMatchObject({
        code: "validation",
      });
      const forged = Buffer.from(JSON.stringify({ k: ["A"], id: "not-a-uuid" })).toString(
        "base64url",
      );
      await expect(listClients(db, reader, { q: "", cursor: forged })).rejects.toMatchObject({
        code: "validation",
      });
    });
  });

  describe("bank accounts and contacts", () => {
    it("refuses an IBAN with a bad check digit and a duplicate IBAN", async () => {
      const clientId = await newClient();
      const good = iban("AG000225100013104168");
      await expect(
        addBankAccount(db, admin, { clientId, iban: good.replace(/^MD../, "MD00") }),
      ).rejects.toThrow();
      await addBankAccount(db, admin, {
        clientId,
        iban: good.toLowerCase().replace(/(.{4})/g, "$1 "),
      });
      const other = await newClient();
      await expect(
        addBankAccount(db, admin, { clientId: other, iban: good }),
      ).rejects.toMatchObject({
        code: "iban_taken",
      });
    });

    it("keeps one primary IBAN per client: the service switches, the database refuses two", async () => {
      const clientId = await newClient();
      const a = await addBankAccount(db, admin, {
        clientId,
        iban: iban("AG000000000000000001"),
        isPrimary: true,
      });
      const b = await addBankAccount(db, admin, {
        clientId,
        iban: iban("AG000000000000000002"),
        isPrimary: true,
      });
      let detail = await getClient(db, reader, clientId);
      expect(detail.bankAccounts.filter((x) => x.isPrimary).map((x) => x.id)).toEqual([b.id]);
      await setPrimaryBankAccount(db, admin, { bankAccountId: a.id });
      detail = await getClient(db, reader, clientId);
      expect(detail.bankAccounts.filter((x) => x.isPrimary).map((x) => x.id)).toEqual([a.id]);
      expect(
        await sqlState(
          sql`UPDATE register.client_bank_account SET is_primary = true WHERE client_id = ${clientId}`,
        ),
      ).toBe("23505");
      await archiveBankAccount(db, admin, { bankAccountId: a.id });
      detail = await getClient(db, reader, clientId);
      expect(detail.bankAccounts.map((x) => x.id)).toEqual([b.id]);
      expect(await audits("register.bank_account.archive", a.id)).toHaveLength(1);
    });

    it("audits contact changes without their phone number or email", async () => {
      const clientId = await newClient();
      const { id } = await addContact(db, admin, {
        clientId,
        fullName: "Ion Popescu",
        phone: "+373 69 123 456",
        email: "ion@example.md",
        receivesDocuments: true,
      });
      await updateContact(db, admin, {
        contactId: id,
        fullName: "Ion Popescu",
        phone: "+37369000000",
        email: null,
      });
      await archiveContact(db, admin, { contactId: id });
      const rows = JSON.stringify([
        ...(await audits("register.contact.add", id)),
        ...(await audits("register.contact.update", id)),
        ...(await audits("register.contact.archive", id)),
      ]);
      expect(rows).not.toContain("69123456");
      expect(rows).not.toContain("ion@example.md");
      expect(rows).toContain("phoneChanged");
      expect((await getClient(db, reader, clientId)).contacts).toEqual([]);
    });
  });

  describe("buildings and elevators", () => {
    it("adds a new client and its first building together, audited as two (Sales > Qualify)", async () => {
      const made = await createClientWithBuilding(db, admin, {
        legalName: "Asociația Proprietarilor 41",
        legalAddress: "str. Miorița 5, Chișinău",
        idno: uniqueIdno(),
        type: "residential",
        addressLine: "str. Miorița 5",
      });
      const detail = await getClient(db, reader, made.id);
      expect(detail.buildings.map((b) => b.id)).toEqual([made.buildingId]);
      expect(detail.buildings[0]?.locality).toBe("Chișinău");
      expect(await audits("register.client.create", made.id)).toHaveLength(1);
      expect(await audits("register.building.create", made.buildingId)).toHaveLength(1);
    });

    it("keeps no client when its building is refused, and needs both permissions", async () => {
      const idno = uniqueIdno();
      await expect(
        createClientWithBuilding(db, admin, {
          legalName: "No building",
          legalAddress: "x",
          idno,
          type: "residential",
          addressLine: "",
        }),
      ).rejects.toBeTruthy();
      const { rows } = await db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM register.client WHERE idno = ${idno}`,
      );
      expect(rows[0]?.n).toBe(0);

      const clientsOnly = actor(admin.userId, ["register.read", "register.client.write"]);
      await expect(
        createClientWithBuilding(db, clientsOnly, {
          legalName: "Half",
          legalAddress: "x",
          type: "residential",
          addressLine: "str. B 2",
        }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it("changes a building's type only through setBuildingType with its own permission", async () => {
      const clientId = await newClient();
      const { id } = await createBuilding(db, admin, {
        clientId,
        type: "residential",
        addressLine: "str. A 1",
      });
      const writer = actor(admin.userId, ["register.read", "register.building.write"]);
      await updateBuilding(db, writer, {
        buildingId: id,
        addressLine: "str. A 1/2",
        locality: "Bălți",
      });
      await expect(
        setBuildingType(db, writer, {
          buildingId: id,
          type: "commercial",
          reason: "Shop on the ground floor",
        }),
      ).rejects.toMatchObject({ code: "forbidden" });
      await setBuildingType(db, admin, {
        buildingId: id,
        type: "commercial",
        reason: "Shop on the ground floor",
      });
      expect(await audits("register.building.set_type", id)).toEqual([
        {
          before: { type: "residential" },
          after: { type: "commercial", reason: "Shop on the ground floor" },
        },
      ]);
      expect(await events("register.building.type_changed.v1", id)).toHaveLength(1);
      await expect(
        setBuildingType(db, admin, {
          buildingId: id,
          type: "commercial",
          reason: "No change at all",
        }),
      ).rejects.toMatchObject({ code: "unchanged" });
    });

    it("gives elevators IDs of the kind's letter and one company-wide number (ADR-102)", async () => {
      const { elevatorId, buildingId, clientId } = await chain();
      const second = await createElevator(db, admin, {
        buildingId,
        kind: "lifting_platform",
        entrance: "scara 2",
        capacityKg: 400,
        stops: 9,
      });
      const first = await getElevator(db, reader, elevatorId);
      expect(first.internalCode).toMatch(/^L[1-9][0-9]{4}$/);
      expect(second.internalCode).toMatch(/^P[1-9][0-9]{4}$/);
      expect(Number(first.internalCode.slice(1))).toBeGreaterThanOrEqual(10001);
      expect(Number(second.internalCode.slice(1))).toBeGreaterThan(
        Number(first.internalCode.slice(1)),
      );
      expect(
        await findElevatorByCode(db, reader, {
          text: `e 12000, лифт ${second.internalCode.toLowerCase().replace("p", "p-")} стоит`,
        }),
      ).toEqual({ id: second.id, internalCode: second.internalCode });
      await updateElevator(db, admin, {
        elevatorId: second.id,
        status: "decommissioned",
        stops: 10,
      });
      const listed = await listElevators(db, reader, { clientId });
      expect(listed.items.map((e) => [e.internalCode, e.status, e.clientId])).toEqual([
        [first.internalCode, "active", clientId],
        [second.internalCode, "decommissioned", clientId],
      ]);
      expect(await audits("register.elevator.update", second.id)).toHaveLength(1);
    });
  });

  describe("contracts, coverage and fees", () => {
    it("refuses overlapping coverage of one elevator; adjacent and open-ended ranges are fine", async () => {
      const { clientId, elevatorId, contractId } = await chain();
      const first = await attachElevatorToContract(
        db,
        admin,
        {
          contractId,
          elevatorId,
          coverageFrom: "2026-01-01",
          coverageUntil: "2026-06-30",
        },
        openPeriods,
      );
      const other = await createContract(db, admin, {
        clientId,
        number: `SRV-${newId().slice(-8)}`,
        signedOn: "2026-06-20",
        validFrom: "2026-01-01",
        validUntil: null,
        idleFeePolicy: "no_adjustment",
      });
      await expect(
        attachElevatorToContract(
          db,
          admin,
          {
            contractId: other.id,
            elevatorId,
            coverageFrom: "2026-06-30",
          },
          openPeriods,
        ),
      ).rejects.toMatchObject({ code: "coverage_overlap" });
      const adjacent = await attachElevatorToContract(
        db,
        admin,
        {
          contractId: other.id,
          elevatorId,
          coverageFrom: "2026-07-01",
        },
        openPeriods,
      );
      // Open-ended from July: nothing later can start.
      await expect(
        attachElevatorToContract(
          db,
          admin,
          { contractId, elevatorId, coverageFrom: "2030-01-01" },
          openPeriods,
        ),
      ).rejects.toMatchObject({ code: "coverage_overlap" });
      expect(first.id).not.toBe(adjacent.id);
      // The database refuses an overlap even without the service.
      expect(
        await sqlState(sql`INSERT INTO register.contract_unit (id, contract_id, elevator_id, coverage)
          VALUES (${newId()}, ${contractId}, ${elevatorId}, '[2026-03-01,2026-04-01)')`),
      ).toBe("23P01");
    });

    it("keeps coverage inside the contract's validity", async () => {
      const { elevatorId, contractId } = await chain("2026-12-31");
      await expect(
        attachElevatorToContract(
          db,
          admin,
          { contractId, elevatorId, coverageFrom: "2025-12-01" },
          openPeriods,
        ),
      ).rejects.toMatchObject({
        code: "validation",
        errors: [{ path: "coverageFrom", code: "outside_contract" }],
      });
      await expect(
        attachElevatorToContract(
          db,
          admin,
          {
            contractId,
            elevatorId,
            coverageFrom: "2026-02-01",
            coverageUntil: null,
          },
          openPeriods,
        ),
      ).rejects.toMatchObject({ errors: [{ path: "coverageUntil", code: "outside_contract" }] });
      await attachElevatorToContract(
        db,
        admin,
        {
          contractId,
          elevatorId,
          coverageFrom: "2026-02-01",
          coverageUntil: "2026-12-31",
        },
        openPeriods,
      );
    });

    it("starts fees on the 1st, splits periods on change and never overlaps them", async () => {
      const { elevatorId, contractId } = await chain();
      const unit = await attachElevatorToContract(
        db,
        admin,
        {
          contractId,
          elevatorId,
          coverageFrom: "2026-01-15",
        },
        openPeriods,
      );
      await setMonthlyFee(
        db,
        admin,
        {
          contractUnitId: unit.id,
          fromMonth: "2026-01",
          monthlyFeeBani: 120_000,
        },
        openPeriods,
      );
      await setMonthlyFee(
        db,
        admin,
        {
          contractUnitId: unit.id,
          fromMonth: "2026-07",
          monthlyFeeBani: "135000",
        },
        openPeriods,
      );
      let contract = await getContract(db, admin, contractId);
      expect(contract.units[0]!.fees).toEqual([
        { from: "2026-01-01", until: "2026-06-30", monthlyFeeBani: 120_000n },
        { from: "2026-07-01", until: null, monthlyFeeBani: 135_000n },
      ]);
      // A change in a month that already has its own fee replaces that amount.
      await setMonthlyFee(
        db,
        admin,
        {
          contractUnitId: unit.id,
          fromMonth: "2026-07",
          monthlyFeeBani: 140_000,
        },
        openPeriods,
      );
      contract = await getContract(db, admin, contractId);
      expect(contract.units[0]!.fees.map((f) => f.monthlyFeeBani)).toEqual([120_000n, 140_000n]);
      // A change before the last period ends at the next one.
      await setMonthlyFee(
        db,
        admin,
        {
          contractUnitId: unit.id,
          fromMonth: "2026-04",
          monthlyFeeBani: 125_000,
        },
        openPeriods,
      );
      contract = await getContract(db, admin, contractId);
      expect(contract.units[0]!.fees).toEqual([
        { from: "2026-01-01", until: "2026-03-31", monthlyFeeBani: 120_000n },
        { from: "2026-04-01", until: "2026-06-30", monthlyFeeBani: 125_000n },
        { from: "2026-07-01", until: null, monthlyFeeBani: 140_000n },
      ]);
      expect(await audits("register.fee.set", unit.id)).toHaveLength(4);
      expect(await events("register.fee.changed.v1", unit.id)).toHaveLength(4);

      await expect(
        setMonthlyFee(
          db,
          admin,
          {
            contractUnitId: unit.id,
            fromMonth: "2025-12",
            monthlyFeeBani: 1,
          },
          openPeriods,
        ),
      ).rejects.toMatchObject({ errors: [{ path: "fromMonth", code: "outside_coverage" }] });
      expect(
        await sqlState(sql`INSERT INTO register.fee_version (id, contract_unit_id, effective, monthly_fee_bani, created_by)
          VALUES (${newId()}, ${unit.id}, '[2027-01-02,)', 1, ${admin.userId})`),
      ).toBe("23514");
      expect(
        await sqlState(sql`INSERT INTO register.fee_version (id, contract_unit_id, effective, monthly_fee_bani, created_by)
          VALUES (${newId()}, ${unit.id}, '[2026-05-01,2026-06-01)', 1, ${admin.userId})`),
      ).toBe("23P01");
    });

    it("shows fees only with billing.read or register.fee.write", async () => {
      const { elevatorId, contractId } = await chain();
      const unit = await attachElevatorToContract(
        db,
        admin,
        {
          contractId,
          elevatorId,
          coverageFrom: "2026-01-01",
        },
        openPeriods,
      );
      await setMonthlyFee(
        db,
        admin,
        {
          contractUnitId: unit.id,
          fromMonth: "2026-01",
          monthlyFeeBani: 99_00,
        },
        openPeriods,
      );
      const hidden = await getContract(db, reader, contractId);
      expect(hidden.feesVisible).toBe(false);
      expect(hidden.units[0]!.fees).toEqual([]);
      const billing = actor(reader.userId, ["register.read", "billing.read"]);
      expect((await getContract(db, billing, contractId)).units[0]!.fees).toHaveLength(1);
      const list = await listElevators(db, reader, { q: "" });
      expect(list.items.every((e) => e.monthlyFeeBani === null)).toBe(true);
    });

    it("terminates a contract: validity and coverage end, later fee periods are cut, an event goes out", async () => {
      const { elevatorId, contractId } = await chain();
      const unit = await attachElevatorToContract(
        db,
        admin,
        {
          contractId,
          elevatorId,
          coverageFrom: "2026-01-01",
        },
        openPeriods,
      );
      await setMonthlyFee(
        db,
        admin,
        {
          contractUnitId: unit.id,
          fromMonth: "2026-01",
          monthlyFeeBani: 100_000,
        },
        openPeriods,
      );
      await setMonthlyFee(
        db,
        admin,
        {
          contractUnitId: unit.id,
          fromMonth: "2026-09",
          monthlyFeeBani: 110_000,
        },
        openPeriods,
      );
      await expect(
        terminateContract(
          db,
          admin,
          { contractId, lastDay: "2026-08-15", reason: "Client moved" },
          openPeriods,
        ),
      ).rejects.toMatchObject({ code: "fees_after_end" });
      await terminateContract(
        db,
        admin,
        {
          contractId,
          lastDay: "2026-09-15",
          reason: "Client moved away",
        },
        openPeriods,
      );
      const contract = await getContract(db, admin, contractId);
      expect(contract.status).toBe("terminated");
      expect(contract.validUntil).toBe("2026-09-15");
      expect(contract.units[0]).toMatchObject({ coverageUntil: "2026-09-15" });
      expect(contract.units[0]!.fees.at(-1)).toEqual({
        from: "2026-09-01",
        until: "2026-09-30",
        monthlyFeeBani: 110_000n,
      });
      expect(await events("register.contract.terminated.v1", contractId)).toHaveLength(1);
      await expect(
        terminateContract(
          db,
          admin,
          {
            contractId,
            lastDay: "2026-10-01",
            reason: "Twice is too much",
          },
          openPeriods,
        ),
      ).rejects.toMatchObject({ code: "already_terminated" });
      // The elevator is free again from the next day.
      const { id: next } = await createContract(db, admin, {
        clientId: contract.clientId,
        number: `SRV-${newId().slice(-8)}`,
        signedOn: "2026-09-10",
        validFrom: "2026-09-16",
        idleFeePolicy: "fixed_per_idle_day",
        idleFeeParams: { perDayBani: 5_000 },
      });
      await attachElevatorToContract(
        db,
        admin,
        {
          contractId: next,
          elevatorId,
          coverageFrom: "2026-09-16",
        },
        openPeriods,
      );
    });

    it("cancels a unit that would only start after the end, and a unit entered by mistake", async () => {
      const { clientId, elevatorId, contractId } = await chain();
      const later = await attachElevatorToContract(
        db,
        admin,
        {
          contractId,
          elevatorId,
          coverageFrom: "2027-01-01",
        },
        openPeriods,
      );
      await terminateContract(
        db,
        admin,
        {
          contractId,
          lastDay: "2026-06-30",
          reason: "Ended early by client",
        },
        openPeriods,
      );
      expect((await getContract(db, admin, contractId)).units).toEqual([]);
      expect(await audits("register.contract_unit.cancel", later.id)).toHaveLength(1);
      // The cancelled period no longer blocks the elevator.
      const { id: next } = await createContract(db, admin, {
        clientId,
        number: `SRV-${newId().slice(-8)}`,
        signedOn: "2026-12-01",
        validFrom: "2027-01-01",
        idleFeePolicy: "no_adjustment",
      });
      const unit = await attachElevatorToContract(
        db,
        admin,
        {
          contractId: next,
          elevatorId,
          coverageFrom: "2027-01-01",
        },
        openPeriods,
      );
      await cancelContractUnitEntry(
        db,
        admin,
        {
          contractUnitId: unit.id,
          reason: "Wrong elevator picked",
        },
        openPeriods,
      );
      await expect(
        cancelContractUnitEntry(
          db,
          admin,
          {
            contractUnitId: unit.id,
            reason: "Wrong elevator again",
          },
          openPeriods,
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        setMonthlyFee(
          db,
          admin,
          {
            contractUnitId: unit.id,
            fromMonth: "2027-01",
            monthlyFeeBani: 1,
          },
          openPeriods,
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      await attachElevatorToContract(
        db,
        admin,
        {
          contractId: next,
          elevatorId,
          coverageFrom: "2027-01-01",
        },
        openPeriods,
      );
    });

    it("ends one unit's coverage and updates a contract with an audit row", async () => {
      const { elevatorId, contractId } = await chain();
      const unit = await attachElevatorToContract(
        db,
        admin,
        {
          contractId,
          elevatorId,
          coverageFrom: "2026-01-01",
        },
        openPeriods,
      );
      await expect(
        endCoverage(db, admin, { contractUnitId: unit.id, lastDay: "2025-12-31" }, openPeriods),
      ).rejects.toMatchObject({
        errors: [{ path: "lastDay", code: "before_start" }],
      });
      await endCoverage(db, admin, { contractUnitId: unit.id, lastDay: "2026-03-31" }, openPeriods);
      await expect(
        endCoverage(db, admin, { contractUnitId: unit.id, lastDay: "2026-04-30" }, openPeriods),
      ).rejects.toMatchObject({
        errors: [{ path: "lastDay", code: "after_end" }],
      });
      expect((await getContract(db, admin, contractId)).units[0]!.coverageUntil).toBe("2026-03-31");
      await updateContract(db, admin, {
        contractId,
        number: `SRV-${newId().slice(-8)}`,
        signedOn: "2026-01-11",
        paymentTermsDays: 30,
        idleFeePolicy: "waive_if_idle_at_least",
        idleFeeParams: { thresholdDays: 10 },
      });
      const updated = await getContract(db, admin, contractId);
      expect(updated).toMatchObject({
        paymentTermsDays: 30,
        idleFeePolicy: "waive_if_idle_at_least",
      });
      expect(await audits("register.contract.update", contractId)).toHaveLength(1);
    });
  });

  it("splits clients and lifts by agreement and equipment type (CRM revision 1)", async () => {
    const tag = `Agr ${newId().slice(-6)}`;
    const both = await createClient(db, admin, { legalName: `${tag} Both`, legalAddress: "x" });
    const install = await createClient(db, admin, {
      legalName: `${tag} Install`,
      legalAddress: "x",
    });
    const none = await createClient(db, admin, { legalName: `${tag} None`, legalAddress: "x" });
    const lift = async (clientId: string, kind?: "travelator" | "escalator") => {
      const { id: buildingId } = await createBuilding(db, admin, {
        clientId,
        type: "commercial",
        addressLine: `${tag} str. 1`,
      });
      return (await createElevator(db, admin, { buildingId, ...(kind ? { kind } : {}) })).id;
    };
    const contract = async (clientId: string, kind: "servicing" | "installation") =>
      (
        await createContract(db, admin, {
          clientId,
          kind,
          number: `${kind === "servicing" ? "S" : "I"}-${newId().slice(-8)}`,
          signedOn: "2026-01-10",
          validFrom: "2026-01-01",
          idleFeePolicy: "pro_rata_calendar_days",
        })
      ).id;
    const serviced = await lift(both.id);
    const walkway = await lift(both.id, "travelator");
    const installed = await lift(install.id, "escalator");
    await lift(none.id);
    const srv = await contract(both.id, "servicing");
    await contract(both.id, "installation");
    await contract(install.id, "installation");
    // Only a servicing contract covers single lifts; installation counts for the whole client.
    await attachElevatorToContract(
      db,
      admin,
      { contractId: srv, elevatorId: serviced, coverageFrom: "2026-01-01" },
      openPeriods,
    );
    const now = () => new Date("2026-12-14T10:00:00Z");

    const names = async (agreement?: "maintenance" | "installation") =>
      (await listClientTable(db, reader, { q: tag, ...(agreement ? { agreement } : {}) })).rows
        .map((c) => c.legalName)
        .sort();
    expect(await names()).toEqual([`${tag} Both`, `${tag} Install`, `${tag} None`]);
    expect(await names("maintenance")).toEqual([`${tag} Both`]);
    expect(await names("installation")).toEqual([`${tag} Both`, `${tag} Install`]);

    const lifts = async (filter: {
      agreement?: "maintenance" | "installation";
      equipment?: "elevator" | "travelator" | "escalator" | "other";
    }) =>
      (await listElevatorTable(db, reader, { q: tag, ...filter }, { now })).rows
        .map((e) => e.id)
        .sort();
    expect(await lifts({})).toHaveLength(4);
    expect(await lifts({ agreement: "maintenance" })).toEqual([serviced]);
    expect(await lifts({ agreement: "installation" })).toEqual(
      [serviced, walkway, installed].sort(),
    );
    expect(await lifts({ equipment: "travelator" })).toEqual([walkway]);
    expect(await lifts({ equipment: "escalator" })).toEqual([installed]);
    // A lift under two contracts is listed once, with the maintenance contract shown.
    const row = (await listElevatorTable(db, reader, { q: tag }, { now })).rows.filter(
      (e) => e.id === serviced,
    );
    expect(row).toHaveLength(1);
    expect(row[0]!.contractId).toBe(srv);
    expect(row[0]!.agreementKinds).toEqual(["installation", "servicing"]);
    expect(row[0]!.monthlyFeeBani).toBeNull();

    await expect(listClientTable(db, actor(reader.userId, []), {})).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(listElevatorTable(db, actor(reader.userId, []), {})).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      listElevatorTable(db, reader, { agreement: "rent" as "maintenance" }),
    ).rejects.toBeDefined();
  });

  it("finds clients and elevators for the global search", async () => {
    const { clientId, buildingId } = await chain();
    const name = `Căutare ${newId().slice(-6)}`;
    await updateClient(db, admin, { clientId, legalName: name, legalAddress: "x" });
    await updateBuilding(db, admin, { buildingId, addressLine: `str. ${name}` });
    const hits = await searchRegister(db, reader, { q: name });
    expect(hits.map((h) => h.kind)).toEqual(["client", "elevator"]);
    expect(hits[1]!.hint).toBe(name);
    expect(await searchRegister(db, reader, { q: "a" })).toEqual([]);
    await expect(searchRegister(db, actor(reader.userId, []), { q: name })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("lists the serial number and finds an elevator by part of it, in any case", async () => {
    const { elevatorId } = await chain();
    const tag = newId().slice(-8).toUpperCase();
    const serialNo = `SN-${tag}-77`;
    await updateElevator(db, admin, { elevatorId, status: "active", serialNo });

    for (const q of [serialNo, `${tag}-7`, serialNo.toLowerCase()]) {
      const { rows } = await listElevatorTable(db, reader, { q });
      expect(rows.map((e) => [e.id, e.serialNo])).toEqual([[elevatorId, serialNo]]);
    }
    expect((await searchRegister(db, reader, { q: serialNo })).map((h) => h.id)).toEqual([
      elevatorId,
    ]);
  });

  it("finds an elevator by its whole serial number in the phone, task and Telegram search", async () => {
    const { elevatorId } = await chain();
    const serialNo = newId().replace(/\D/g, "").slice(-9).padStart(9, "7");
    await updateElevator(db, admin, { elevatorId, status: "active", serialNo });
    const ids = async (q: string) => (await matchElevators(db, reader, { q })).map((m) => m.id);
    expect(await ids(serialNo)).toEqual([elevatorId]);
    expect((await ids(`лифт ${serialNo} скрипит`))[0]).toBe(elevatorId);
    expect(await ids(`${serialNo.slice(0, 3)} ${serialNo.slice(3)}`)).toEqual([elevatorId]);
    // Part of a number in a message names no elevator.
    expect(await ids(serialNo.slice(1))).toEqual([]);
  });

  it("keeps a serial number added while the office form was open", async () => {
    const { elevatorId } = await chain();
    await addElevatorSerial(db, admin, { elevatorId, serialNo: "447105" });
    const save = (serialNo: string, serialNoWas: string) =>
      updateElevator(db, admin, { elevatorId, status: "active", stops: 9, serialNo, serialNoWas });
    await save("", "");
    expect(await getElevator(db, reader, elevatorId)).toMatchObject({
      serialNo: "447105",
      stops: 9,
    });
    // Clearing it on purpose still works.
    await save("", "447105");
    expect((await getElevator(db, reader, elevatorId)).serialNo).toBeNull();
  });

  it("lets a technician add a missing serial number once, audited; the office corrects it", async () => {
    const { elevatorId } = await chain();
    const technician = actor(admin.userId, ["register.read", "register.elevator.serial"]);
    await addElevatorSerial(db, technician, { elevatorId, serialNo: " 447105 " });
    expect((await getElevator(db, reader, elevatorId)).serialNo).toBe("447105");
    await expect(
      addElevatorSerial(db, technician, { elevatorId, serialNo: "447106" }),
    ).rejects.toMatchObject({ code: "serial_already_set" });
    await expect(
      updateElevator(db, technician, { elevatorId, status: "active", serialNo: "447106" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect((await getElevator(db, reader, elevatorId)).serialNo).toBe("447105");
    expect(await audits("register.elevator.update", elevatorId)).toHaveLength(1);
    await expect(
      addElevatorSerial(db, technician, { elevatorId: newId(), serialNo: "1" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("refuses every mutation to a reader and writes no audit row", async () => {
    const { clientId, buildingId, elevatorId, contractId } = await chain();
    const unit = await attachElevatorToContract(
      db,
      admin,
      {
        contractId,
        elevatorId,
        coverageFrom: "2026-01-01",
      },
      openPeriods,
    );
    const before = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM audit.audit_log`,
    );
    const calls: ((c: ActorContext) => Promise<unknown>)[] = [
      (c) => createClient(db, c, { legalName: "x", legalAddress: "y" }),
      (c) => updateClient(db, c, { clientId, legalName: "x", legalAddress: "y" }),
      (c) => archiveClient(db, c, { id: clientId, reason: "no reason" }),
      (c) => addBankAccount(db, c, { clientId, iban: iban("AG000000000000000099") }),
      (c) => setPrimaryBankAccount(db, c, { bankAccountId: newId() }),
      (c) => archiveBankAccount(db, c, { bankAccountId: newId() }),
      (c) => addContact(db, c, { clientId, fullName: "Ana Rusu" }),
      (c) => updateContact(db, c, { contactId: newId(), fullName: "Ana Rusu" }),
      (c) => archiveContact(db, c, { contactId: newId() }),
      (c) => createBuilding(db, c, { clientId, type: "residential", addressLine: "x" }),
      (c) =>
        createClientWithBuilding(db, c, {
          legalName: "x",
          legalAddress: "y",
          type: "residential",
          addressLine: "z",
        }),
      (c) => updateBuilding(db, c, { buildingId, addressLine: "x" }),
      (c) => setBuildingType(db, c, { buildingId, type: "commercial", reason: "because" }),
      (c) => createElevator(db, c, { buildingId }),
      (c) => addElevatorSerial(db, c, { elevatorId, serialNo: "447105" }),
      (c) => setElevatorLinkUps(db, c, { elevatorId, dispatcherLink: "no", ups: "yes" }),
      (c) => updateElevator(db, c, { elevatorId, status: "active" }),
      (c) =>
        createContract(db, c, {
          clientId,
          number: "X",
          signedOn: "2026-01-01",
          validFrom: "2026-01-01",
          idleFeePolicy: "no_adjustment",
        }),
      (c) =>
        updateContract(db, c, {
          contractId,
          number: "X",
          signedOn: "2026-01-01",
          idleFeePolicy: "no_adjustment",
        }),
      (c) =>
        attachElevatorToContract(
          db,
          c,
          { contractId, elevatorId, coverageFrom: "2027-01-01" },
          openPeriods,
        ),
      (c) => endCoverage(db, c, { contractUnitId: unit.id, lastDay: "2026-02-28" }, openPeriods),
      (c) =>
        setMonthlyFee(
          db,
          c,
          { contractUnitId: unit.id, fromMonth: "2026-01", monthlyFeeBani: 1 },
          openPeriods,
        ),
      (c) =>
        terminateContract(
          db,
          c,
          { contractId, lastDay: "2026-02-28", reason: "because" },
          openPeriods,
        ),
    ];
    for (const call of calls)
      await expect(call(reader)).rejects.toMatchObject({ code: "forbidden" });
    const nobody = actor(reader.userId, []);
    for (const read of [
      () => listClients(db, nobody, {}),
      () => getClient(db, nobody, clientId),
      () => listElevators(db, nobody, {}),
      () => getElevator(db, nobody, elevatorId),
      () => getContract(db, nobody, contractId),
    ]) {
      await expect(read()).rejects.toMatchObject({ code: "forbidden" });
    }
    const after = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM audit.audit_log`,
    );
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
    await expect(getClient(db, reader, newId())).rejects.toMatchObject({ code: "not_found" });
  });
});
