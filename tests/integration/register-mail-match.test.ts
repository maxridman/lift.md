import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  addContact,
  archiveContact,
  createClient,
  matchClientsByAddress,
} from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M9 (ADR-065): which register clients an email address points to. Exact when
 * the client's or an active contact's email is the address; domain when only
 * the domain is shared, never for public mail providers.
 */
describeWithDb("register: clients by email address", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let reader: UserActor;
  let dacia: string;
  let nord: string;

  const actor = (userId: string, permissions: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "admin",
    permissions: new Set(permissions),
    requestId: newId(),
  });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "admin" }), PERMISSION_CODES);
    reader = actor(await createUser(db, { role: "technician" }), ["register.read"]);
    dacia = (
      await createClient(db, admin, {
        legalName: "Asociația Dacia 23",
        legalAddress: "Chișinău",
        email: "office@dacia23.md",
      })
    ).id;
    nord = (await createClient(db, admin, { legalName: "Nord SRL", legalAddress: "Bălți" })).id;
    await addContact(db, admin, { clientId: nord, fullName: "Ana", email: "Ana@Nord.md" });
    await addContact(db, admin, { clientId: nord, fullName: "Ion", email: "ion@gmail.com" });
    const gone = await addContact(db, admin, {
      clientId: dacia,
      fullName: "Old",
      email: "old@former.md",
    });
    await archiveContact(db, admin, { contactId: gone.id });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  const publicDomains = new Set(["gmail.com"]);

  it("matches exactly by client and contact email, case-insensitively", async () => {
    const found = await matchClientsByAddress(db, reader, {
      addresses: ["OFFICE@dacia23.md", "ana@nord.md", "ion@gmail.com"],
      publicDomains,
    });
    expect(found).toEqual({
      "office@dacia23.md": [{ clientId: dacia, match: "exact" }],
      "ana@nord.md": [{ clientId: nord, match: "exact" }],
      "ion@gmail.com": [{ clientId: nord, match: "exact" }],
    });
  });

  it("matches by domain, but never by a public provider's domain", async () => {
    const found = await matchClientsByAddress(db, reader, {
      addresses: ["boss@nord.md", "someone@gmail.com", "x@unknown.md"],
      publicDomains,
    });
    expect(found).toEqual({ "boss@nord.md": [{ clientId: nord, match: "domain" }] });
  });

  it("ignores archived contacts", async () => {
    const found = await matchClientsByAddress(db, reader, {
      addresses: ["old@former.md", "new@former.md"],
      publicDomains,
    });
    expect(found).toEqual({});
  });

  it("skips malformed addresses instead of failing the whole batch", async () => {
    const found = await matchClientsByAddress(db, reader, {
      addresses: ["", "x", "a@b@nord.md", `${"a".repeat(400)}@nord.md`, "ana@nord.md"],
      publicDomains,
    });
    expect(found).toEqual({ "ana@nord.md": [{ clientId: nord, match: "exact" }] });
  });

  it("needs register.read", async () => {
    await expect(
      matchClientsByAddress(db, actor(reader.userId, []), {
        addresses: ["a@b.md"],
        publicDomains,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
