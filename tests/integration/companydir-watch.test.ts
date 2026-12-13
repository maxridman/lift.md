import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { companyLookup } from "../../src/composition";
import { createFakeCompanyLookup } from "../../src/composition/company-lookup-fake";
import {
  changesForIdnos,
  listSnapshots,
  requestSync,
  SYNC_REQUESTED,
} from "../../src/modules/companydir";
import { importRegisterFile, sha256File } from "../../src/modules/companydir/service/sync";
import {
  browseCompanies,
  companyForClientForm,
  createClient,
  getClient,
  getClientRegisterInfo,
  getRegisterCompany,
  listClientRegisterChanges,
  lookupCompanies,
  updateClient,
  updateClientFromRegister,
} from "../../src/modules/register";
import type { ActorContext, UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden } from "../../src/platform/problem";
import {
  type AspRow,
  AUGUSTELIFT,
  syntheticCompany,
  writeAspWorkbook,
} from "../factories/asp-register";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Plan m1-company-directory steps 6 and 7 (ADR-062): the register reaches
 * the state register only through the CompanyLookup port, here the real one
 * from composition over a real import. A snapshot that liquidates a client's
 * company shows the client in the watch list.
 */
describeWithDb("state register in the client screens", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let accountant: UserActor;
  const dir = mkdtempSync(join(tmpdir(), "asp-watch-"));
  const deps = { companyLookup };
  const base: AspRow[] = [
    AUGUSTELIFT,
    ...Array.from({ length: 40 }, (_, i) => syntheticCompany(i + 1)),
  ];
  const IDNO = "1003600044662";
  const OTHER_IDNO = String(syntheticCompany(2)["IDNO/ Cod fiscal"]);
  let ours: string;
  let other: string;
  let noIdno: string;
  let fileNo = 0;

  async function load(rows: readonly AspRow[], date: string) {
    fileNo += 1;
    const path = join(dir, `w${fileNo}.xlsx`);
    await writeAspWorkbook(path, { rows, snapshotDate: date });
    return importRegisterFile(db, admin, {
      path,
      sha256: sha256File(readFileSync(path)),
      source: null,
    });
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "admin" }),
      role: "admin",
      permissions: new Set(["companydir.sync", "companydir.read"]),
      requestId: newId(),
    };
    accountant = {
      kind: "user",
      userId: await createUser(db, { role: "accounting" }),
      role: "accounting",
      permissions: new Set([
        "register.read",
        "register.client.write",
        "companydir.read",
        "companydir.watch",
      ]),
      requestId: newId(),
    };
    expect((await load(base, "01.12.2026")).outcome).toBe("applied");
    ours = (
      await createClient(db, accountant, {
        legalName: "AUGUSTELIFT SRL",
        legalForm: "SRL",
        idno: IDNO,
        legalAddress: "mun. Chişinău, str. Veche 2",
      })
    ).id;
    other = (
      await createClient(db, accountant, {
        legalName: 'Societatea cu Răspundere Limitată "TEST COMPANIA 2"',
        legalForm: "SRL",
        idno: OTHER_IDNO,
        legalAddress: "mun. Chişinău, str. Exemplu 2",
      })
    ).id;
    noIdno = (
      await createClient(db, accountant, { legalName: "APC 12", legalAddress: "str. Fără IDNO 1" })
    ).id;
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  describe("New Client form", () => {
    it("finds the company and marks the client that already has its IDNO", async () => {
      const hits = await lookupCompanies(db, accountant, { q: "augustelift" }, deps);
      expect(hits[0]).toMatchObject({
        idno: IDNO,
        status: "active",
        legalFormShort: "SRL",
        existingClient: { id: ours, legalName: "AUGUSTELIFT SRL" },
      });
      const byCode = await lookupCompanies(db, accountant, { q: OTHER_IDNO }, deps);
      expect(byCode[0]?.existingClient?.id).toBe(other);
    });

    it("needs companydir.read and register.client.write", async () => {
      const noDir: ActorContext = {
        ...accountant,
        permissions: new Set(["register.read", "register.client.write"]),
      };
      await expect(lookupCompanies(db, noDir, { q: "aug" }, deps)).rejects.toBeInstanceOf(
        Forbidden,
      );
      const reader: ActorContext = {
        ...accountant,
        permissions: new Set(["register.read", "companydir.read"]),
      };
      await expect(lookupCompanies(db, reader, { q: "aug" }, deps)).rejects.toBeInstanceOf(
        Forbidden,
      );
    });

    it("fails closed without the port", async () => {
      await expect(lookupCompanies(db, accountant, { q: "aug" })).rejects.toThrow(/companyLookup/);
    });

    it("gives the administrator, which the new client keeps as a contact", async () => {
      const company = await companyForClientForm(db, accountant, { idno: IDNO }, deps);
      expect(company).toMatchObject({ administrator: "ZAVTUR ALEXEI", snapshotDate: "2026-12-01" });
      expect(
        await companyForClientForm(db, accountant, { idno: "1003600099990" }, deps),
      ).toBeNull();

      const { id } = await createClient(db, accountant, {
        legalName: "Client cu administrator",
        legalAddress: "str. Test 9",
        administrator: "ZAVTUR ALEXEI",
      });
      const client = await getClient(db, accountant, id);
      expect(client.contacts).toEqual([
        expect.objectContaining({ fullName: "ZAVTUR ALEXEI", position: "Administrator" }),
      ]);
      const { rows } = await db.execute<{ n: string }>(
        sql`SELECT count(*) AS n FROM audit.audit_log
             WHERE action = 'register.contact.add' AND after->>'clientId' = ${id}`,
      );
      expect(rows[0]!.n).toBe("1");
    });
  });

  describe("Company Search", () => {
    const reader = (): ActorContext => ({
      ...accountant,
      permissions: new Set(["register.read", "companydir.read"]),
    });

    it("finds companies for a reader, marking the ones that are our clients", async () => {
      const hits = await browseCompanies(db, reader(), { q: "augustelift" }, deps);
      expect(hits[0]).toMatchObject({
        idno: IDNO,
        existingClient: { id: ours, legalName: "AUGUSTELIFT SRL" },
      });
      // More than the form's 10: the page shows up to 20.
      const many = await browseCompanies(db, reader(), { q: "test compania" }, deps);
      expect(many).toHaveLength(20);
      for (const h of many) {
        expect(h.existingClient?.id ?? null).toBe(h.idno === OTHER_IDNO ? other : null);
      }
    });

    it("gives everything about one company, founders and our client included", async () => {
      const view = await getRegisterCompany(db, reader(), { idno: IDNO }, deps);
      expect(view).toMatchObject({
        legalFormShort: "SRL",
        administrator: "ZAVTUR ALEXEI",
        existingClient: { id: ours },
        company: { idno: IDNO, status: "active", snapshotDate: "2026-12-01" },
      });
      expect(view!.company.roles.filter((r) => r.kind === "founder")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ personName: "CARA VIORICA", shareBp: 5000 }),
        ]),
      );
      const free = String(syntheticCompany(3)["IDNO/ Cod fiscal"]);
      expect(await getRegisterCompany(db, reader(), { idno: free }, deps)).toMatchObject({
        existingClient: null,
        administrator: "POPESCU ION 3",
      });
      expect(await getRegisterCompany(db, reader(), { idno: "1003600099990" }, deps)).toBeNull();
      await expect(getRegisterCompany(db, reader(), { idno: "12ab" }, deps)).rejects.toThrow();
    });

    it("needs register.read and companydir.read", async () => {
      for (const permissions of [["register.read"], ["companydir.read"]] as const) {
        const actor: ActorContext = { ...accountant, permissions: new Set(permissions) };
        await expect(browseCompanies(db, actor, { q: "aug" }, deps)).rejects.toBeInstanceOf(
          Forbidden,
        );
        await expect(getRegisterCompany(db, actor, { idno: IDNO }, deps)).rejects.toBeInstanceOf(
          Forbidden,
        );
      }
    });

    it("keeps the IDNO unique when a company is added as a client again", async () => {
      await expect(
        createClient(db, accountant, {
          legalName: "AUGUSTELIFT again",
          idno: IDNO,
          legalAddress: "str. Test 1",
          administrator: "ZAVTUR ALEXEI",
        }),
      ).rejects.toMatchObject({ code: "idno_taken" });
    });
  });

  describe("State register panel", () => {
    it("says why a client is not in the register", async () => {
      expect(await getClientRegisterInfo(db, accountant, { clientId: noIdno }, deps)).toEqual({
        state: "no_idno",
      });
    });

    it("shows the company and where the client differs", async () => {
      const info = await getClientRegisterInfo(db, accountant, { clientId: ours }, deps);
      expect(info.state).toBe("found");
      if (info.state !== "found") return;
      expect(info.company.roles.map((r) => r.personName)).toContain("CARA VIORICA");
      expect(info.differences.map((d) => d.field)).toEqual(["legalName", "legalAddress"]);
      expect(info.differences[1]).toEqual({
        field: "legalAddress",
        client: "mun. Chişinău, str. Veche 2",
        register: "mun. Chişinău, str. Test 1",
      });
    });

    it("refuses an update when the register copy changed since the page showed it", async () => {
      const before = await getClient(db, accountant, ours);
      await expect(
        updateClientFromRegister(
          db,
          accountant,
          {
            clientId: ours,
            expectedUpdatedAt: before.updatedAt,
            registerSnapshotDate: "2026-11-24",
            fields: ["legalAddress"],
          },
          deps,
        ),
      ).rejects.toMatchObject({ code: "register_changed" });
      expect((await getClient(db, accountant, ours)).legalAddress).toBe(
        "mun. Chişinău, str. Veche 2",
      );
    });

    it("applies the chosen differences once, refusing a stale page", async () => {
      const before = await getClient(db, accountant, ours);
      await updateClientFromRegister(
        db,
        accountant,
        {
          clientId: ours,
          expectedUpdatedAt: before.updatedAt,
          registerSnapshotDate: "2026-12-01",
          fields: ["legalAddress"],
        },
        deps,
      );
      const after = await getClient(db, accountant, ours);
      expect(after.legalAddress).toBe("mun. Chişinău, str. Test 1");
      expect(after.legalName).toBe("AUGUSTELIFT SRL");
      await expect(
        updateClientFromRegister(
          db,
          accountant,
          {
            clientId: ours,
            expectedUpdatedAt: before.updatedAt,
            registerSnapshotDate: "2026-12-01",
            fields: ["legalName"],
          },
          deps,
        ),
      ).rejects.toMatchObject({ code: "stale_client" });
      await expect(
        updateClient(db, accountant, {
          clientId: ours,
          expectedUpdatedAt: before.updatedAt,
          legalName: "X",
          legalAddress: "Y",
        }),
      ).rejects.toBeInstanceOf(Conflict);
      const { rows } = await db.execute<{
        after: { legalAddress: string; source: string; registerSnapshotDate: string };
      }>(
        sql`SELECT after FROM audit.audit_log
             WHERE action = 'register.client.update' AND entity_id = ${ours}`,
      );
      expect(rows.map((r) => r.after.legalAddress)).toEqual(["mun. Chişinău, str. Test 1"]);
      expect(rows[0]!.after).toMatchObject({
        source: "state_register",
        registerSnapshotDate: "2026-12-01",
      });
    });
  });

  describe("client watch", () => {
    it("lists a client whose company the next snapshot liquidates", async () => {
      expect(await listClientRegisterChanges(db, accountant, {}, deps)).toEqual([]);
      const liquidated = base.map((row) =>
        row === AUGUSTELIFT ? { ...row, "Data lichidării": "05.12.2026" } : row,
      );
      expect((await load(liquidated, "08.12.2026")).outcome).toBe("applied");

      const changes = await listClientRegisterChanges(db, accountant, {}, deps);
      expect(changes).toEqual([
        expect.objectContaining({
          clientId: ours,
          clientName: "AUGUSTELIFT SRL",
          idno: IDNO,
          kind: "status",
          oldValue: "active",
          newValue: "liquidated",
          status: "liquidated",
          snapshotDate: "2026-12-08",
        }),
      ]);
      // A company that isn't a client of ours is not listed.
      expect(await changesForIdnos(db, accountant, { idnos: ["1003600099990"] })).toEqual([]);
    });

    it("needs companydir.watch", async () => {
      const writer: ActorContext = {
        ...accountant,
        permissions: new Set(["register.read", "companydir.read"]),
      };
      await expect(listClientRegisterChanges(db, writer, {}, deps)).rejects.toBeInstanceOf(
        Forbidden,
      );
    });

    it("works the same through the fake port", async () => {
      const fake = createFakeCompanyLookup(
        [],
        [
          {
            idno: OTHER_IDNO,
            companyName: "TEST COMPANIA 2",
            status: "insolvent",
            kind: "leaders",
            oldValue: "A [Administrator]",
            newValue: "B [Administrator al procesului de insolvabilitate]",
            snapshotDate: "2026-12-08",
          },
        ],
      );
      const changes = await listClientRegisterChanges(db, accountant, {}, { companyLookup: fake });
      expect(changes).toEqual([expect.objectContaining({ clientId: other, kind: "leaders" })]);
    });
  });

  describe("import report", () => {
    it("lists the runs newest first for companydir.sync only", async () => {
      const runs = await listSnapshots(db, admin);
      expect(runs.map((r) => [r.snapshotDate, r.outcome, r.manual])).toEqual([
        ["2026-12-08", "applied", true],
        ["2026-12-01", "applied", true],
      ]);
      expect(runs[0]).toMatchObject({ rowsTotal: 41, rowsChanged: 1 });
      await expect(listSnapshots(db, accountant)).rejects.toBeInstanceOf(Forbidden);
    });

    it("queues a manual run through the outbox, audited", async () => {
      const queued = await requestSync(db, admin);
      expect(queued).toEqual({ status: "queued", runId: expect.any(String) });
      const { rows } = await db.execute<{ payload: { manual: boolean; requestedBy: string } }>(
        sql`SELECT payload FROM platform.outbox WHERE event_type = ${SYNC_REQUESTED}`,
      );
      expect(rows.map((r) => r.payload)).toEqual([
        { runId: queued.runId, manual: true, requestedBy: admin.userId },
      ]);
      const audit = await db.execute<{ n: string }>(
        sql`SELECT count(*) AS n FROM audit.audit_log WHERE action = 'companydir.sync.request'`,
      );
      expect(audit.rows[0]!.n).toBe("1");
      await expect(requestSync(db, accountant)).rejects.toBeInstanceOf(Forbidden);
    });
  });
});
