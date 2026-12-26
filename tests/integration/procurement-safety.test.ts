import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { syncCatalog } from "../../src/modules/identity";
import {
  addCertificates,
  cancelRequest,
  chooseQuote,
  createQuote,
  createRequest,
  getQuotes,
  getRequest,
  markOrdered,
  receiveLines,
  removeCertificate,
  type SafetyKind,
  setPaidAmount,
  setSafetyKind,
} from "../../src/modules/procurement";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Safety parts and earlier prices (ADR-106 step 1b): no order of a safety
 * part without its declaration of conformity, and what a part cost before.
 */
describeWithDb("procurement safety parts and earlier prices", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  let reader: UserActor;
  const deps = { now: () => new Date("2026-12-26T09:00:00Z") };

  const actor = (
    userId: string,
    role: string,
    permissions: readonly PermissionCode[],
  ): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(permissions),
    requestId: newId(),
  });
  type Item = { name: string; code?: string; quantity?: string };
  const newRequest = async (...items: Item[]) => {
    const { id } = await createRequest(
      db,
      buyer,
      {
        origin: "manual",
        lines: items.map((i) => ({
          name: i.name,
          code: i.code ?? null,
          quantity: i.quantity ?? "1",
          unit: "buc",
        })),
      },
      deps,
    );
    return id;
  };
  const read = (id: string) => getRequest(db, buyer, { id });
  /** The reference every change of a line needs: request, its version, the line. */
  const refOf = async (id: string, at = 0) => {
    const { request, lines } = await read(id);
    return { id, version: request.version, lineId: lines[at]!.id };
  };
  const say = async (id: string, kind: SafetyKind, at = 0) =>
    setSafetyKind(db, buyer, { ...(await refOf(id, at)), kind }, deps);
  const order = async (id: string) =>
    markOrdered(db, buyer, { id, version: (await read(id)).request.version }, deps);
  const upload = async (
    by = buyer,
    { owner = "purchasecert", status = "verified" } = {},
  ): Promise<string> => {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`${owner}/${id}`}, 'CE declaration.pdf', 'application/pdf', 10, ${"c".repeat(64)}, ${owner}, ${by.userId}, ${status}, 'clean')`);
    return id;
  };
  const certify = async (id: string, at = 0) => {
    const fileId = await upload();
    await addCertificates(db, buyer, { ...(await refOf(id, at)), fileIds: [fileId] }, deps);
    return fileId;
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    buyer = actor(await createUser(db, { role: "procurement" }), "procurement", PERMISSION_CODES);
    reader = actor(await createUser(db, { role: "servicing" }), "servicing", ["procurement.read"]);
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("orders ordinary parts without a question", async () => {
    const id = await newRequest({ name: "Door board" });
    await order(id);
    expect((await read(id)).request.status).toBe("ordered");
  });

  it("asks what an item is when its name looks like a safety part, then takes 'not one'", async () => {
    const id = await newRequest({ name: "Door board" }, { name: "Замок двери шахты" });
    await expect(order(id)).rejects.toMatchObject({ code: "safety_kind_missing" });
    await say(id, "none", 1);
    await order(id);
  });

  it("refuses a safety part without a certificate, without any quote", async () => {
    const id = await newRequest({ name: "OL35" });
    await say(id, "overspeed_governor");
    await expect(order(id)).rejects.toMatchObject({ code: "certificate_missing" });
    // Also straight in the database.
    await expect(
      db.execute(sql`UPDATE procurement.purchase_request
        SET status = 'ordered', ordered_at = now(), ordered_by = ${buyer.userId} WHERE id = ${id}`),
    ).rejects.toThrow();
    const fileId = await certify(id);
    const { certificates, lines } = await read(id);
    expect(certificates).toMatchObject([{ id: fileId, lineId: lines[0]!.id }]);
    await order(id);
  });

  it("doesn't count a certificate that was found infected later", async () => {
    const id = await newRequest({ name: "Buffer" });
    await say(id, "buffer");
    const fileId = await certify(id);
    await db.execute(sql`UPDATE documents.file SET scan_status = 'infected' WHERE id = ${fileId}`);
    await expect(order(id)).rejects.toMatchObject({ code: "certificate_missing" });
  });

  it("asks for a certificate again once it is removed, and keeps it after ordering", async () => {
    const id = await newRequest({ name: "Buffer" });
    await say(id, "buffer");
    const first = await certify(id);
    await removeCertificate(db, buyer, { ...(await refOf(id)), fileId: first }, deps);
    await expect(order(id)).rejects.toMatchObject({ code: "certificate_missing" });
    const second = await certify(id);
    await order(id);
    const ref = await refOf(id);
    await expect(
      removeCertificate(db, buyer, { ...ref, fileId: second }, deps),
    ).rejects.toMatchObject({ code: "request_not_new" });
    await expect(setSafetyKind(db, buyer, { ...ref, kind: "none" }, deps)).rejects.toMatchObject({
      code: "request_not_new",
    });
    for (const change of [
      sql`UPDATE procurement.line_certificate SET removed_at = now(), removed_by = ${buyer.userId} WHERE file_id = ${second}`,
      sql`UPDATE procurement.purchase_request_line SET safety_kind = 'none' WHERE id = ${ref.lineId}`,
    ]) {
      await expect(db.execute(change)).rejects.toThrow();
    }
    // A better copy may still be added, also when everything has arrived.
    await receiveLines(
      db,
      buyer,
      { id, version: ref.version, lines: [{ lineId: ref.lineId, quantity: "1" }] },
      deps,
    );
    await certify(id);
    expect((await read(id)).certificates).toHaveLength(2);
  });

  it("takes only a checked file of its own kind, once, on a live request", async () => {
    const id = await newRequest({ name: "Buffer" });
    const add = async (fileId: string) =>
      addCertificates(db, buyer, { ...(await refOf(id)), fileIds: [fileId] }, deps);
    await expect(add(await upload(buyer, { owner: "contracts" }))).rejects.toThrow();
    await expect(add(await upload(buyer, { status: "pending" }))).rejects.toThrow();
    await expect(add(await upload(reader))).rejects.toThrow();
    const used = await certify(id);
    await expect(add(used)).rejects.toMatchObject({ code: "certificate_attached" });
    const other = await refOf(await newRequest({ name: "Buffer" }));
    await expect(
      removeCertificate(db, buyer, { ...other, fileId: used }, deps),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      addCertificates(
        db,
        buyer,
        { ...other, version: other.version + 1, fileIds: [await upload()] },
        deps,
      ),
    ).rejects.toMatchObject({ code: "stale_request" });
    await cancelRequest(
      db,
      buyer,
      { id: other.id, version: other.version, reason: "Not needed" },
      deps,
    );
    await expect(certify(other.id)).rejects.toMatchObject({ code: "request_closed" });
  });

  it("is changed by whoever buys, and read by whoever reads requests", async () => {
    const id = await newRequest({ name: "Buffer" });
    await say(id, "buffer");
    const fileId = await certify(id);
    const ref = await refOf(id);
    await expect(setSafetyKind(db, reader, { ...ref, kind: "none" }, deps)).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(
      addCertificates(db, reader, { ...ref, fileIds: [fileId] }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(removeCertificate(db, reader, { ...ref, fileId }, deps)).rejects.toBeInstanceOf(
      Forbidden,
    );
    expect((await getRequest(db, reader, { id })).certificates).toHaveLength(1);
    const { rows } = await db.execute<{ action: string }>(
      sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY id`,
    );
    expect(rows.map((r) => r.action)).toEqual([
      "procurement.request.create",
      "procurement.request.safety",
      "procurement.certificate.add",
    ]);
  });

  it("shows what the same part number cost before, whoever sold it", async () => {
    const buy = async (code: string, price: string, items: Item[] = []) => {
      const id = await newRequest({ name: "Inverter", code, quantity: "2" }, ...items);
      const { lines } = await read(id);
      const quote = await createQuote(
        db,
        buyer,
        {
          requestId: id,
          sellerName: `Shop ${price}`,
          supply: "domestic",
          vatMode: "included",
          currency: "MDL",
          fxRate: null,
          inlandBani: 0n,
          lines: lines.map((l) => ({ requestLineId: l.id, unitPrice: price, quantity: "2" })),
        },
        deps,
      );
      await chooseQuote(db, buyer, { id: quote.id, version: 1, chosen: true }, deps);
      await order(id);
      return id;
    };
    const first = await buy("GCA-26800\u00a0kx1", "100");
    await setPaidAmount(db, buyer, { requestId: first, paidBani: 25001n }, deps);
    const second = await buy("gca26800kx1", "120", [{ name: "Cable", code: "A1" }]);
    await setPaidAmount(db, buyer, { requestId: second, paidBani: 99900n }, deps);
    await buy("GCA26800KX10", "5");
    const cancelled = await buy("GCA26800KX1", "1");
    await cancelRequest(
      db,
      buyer,
      { id: cancelled, version: (await read(cancelled)).request.version, reason: "Mistake" },
      deps,
    );
    const now = await newRequest(
      { name: "Inverter", code: "GCA 26800KX1" },
      { name: "Cable", code: "A1" },
      { name: "Glue" },
    );
    const { previous } = await getQuotes(db, buyer, { id: now }, deps);
    const line = (await read(now)).lines[0]!.id;
    expect(previous).toHaveLength(2);
    expect(previous.every((p) => p.requestLineId === line && !p.atLeast)).toBe(true);
    expect(previous.find((p) => p.requestId === first)).toMatchObject({
      seller: "Shop 100",
      perUnitBani: 10000n,
      paidPerUnitBani: 12501n,
    });
    // The amount covers two items, so it says nothing about one of them.
    expect(previous.find((p) => p.requestId === second)).toMatchObject({
      perUnitBani: 12000n,
      paidPerUnitBani: null,
    });

    // One order with the number three times is one price, and three orders are shown.
    const same = { name: "Inverter", code: "GCA26800KX1" };
    const third = await buy("GCA26800KX1", "130", [same, same]);
    const later = (await getQuotes(db, buyer, { id: now }, deps)).previous;
    expect(later.map((p) => p.requestId).sort()).toEqual([first, second, third].sort());
  });
});
