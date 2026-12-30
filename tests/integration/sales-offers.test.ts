import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { supplierDetails, vatPolicy } from "../../src/composition";
import { createFakePdfRenderer } from "../../src/integrations/gotenberg/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { saveCompanyProfile } from "../../src/modules/billing";
import { syncCatalog } from "../../src/modules/identity";
import { listMyNotifications } from "../../src/modules/notifications";
import { createBuilding, createClient } from "../../src/modules/register";
import {
  addElevatorSpec,
  approveOffer,
  createLead,
  draftOffer,
  getOpportunity,
  listOffers,
  listOffersAwaitingApproval,
  notifyOfferSubmitted,
  qualifyOpportunity,
  renderOfferPdf,
  returnOffer,
  submitOffer,
  updateOfferDraft,
} from "../../src/modules/sales";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M6 phase 4 (plan row 4): offers are priced with the building's
 * installation-work VAT rule, frozen on submission, approved once with
 * milestones that add up (a sales contract, opportunity won) or returned and
 * redrafted as the next version.
 */
describeWithDb("sales offers and approval", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let seller: UserActor;
  let manager: UserActor;
  let n = 0;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0, vat: vatPolicy };
  const SALES: PermissionCode[] = [
    "register.read",
    "sales.read",
    "sales.write",
    "identity.self.manage",
  ];
  const MANAGER: PermissionCode[] = [
    "register.read",
    "sales.read",
    "sales.write",
    "sales.offer.approve",
    "sales.milestone.write",
    "identity.self.manage",
  ];

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

  /** A qualified opportunity on a fresh client's building, with or without the client's elevator specification. */
  async function opportunity(type: "residential" | "commercial", withSpec = true) {
    n += 1;
    const { id: clientId } = await createClient(db, admin, {
      legalName: `Offer Client ${n} SRL`,
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(7700 + n),
      documentLocale: "ru",
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type,
      addressLine: `str. Oferte ${n}`,
    });
    const { id } = await createLead(
      db,
      seller,
      { title: `Install ${n}`, prospectName: "P", prospectPhone: "069000000", source: "phone" },
      deps,
    );
    await qualifyOpportunity(db, seller, { id, version: 1, clientId, buildingId }, deps);
    if (withSpec) {
      await addElevatorSpec(
        db,
        seller,
        { opportunityId: id, quantity: 1, kind: "passenger" },
        deps,
      );
    }
    return id;
  }

  const LINES = [
    {
      description: "Elevator 630 kg, 9 stops",
      quantity: "1",
      unit: "pcs",
      unitPriceBani: 45_000_000n,
    },
    { description: "Guide rail", quantity: "2.5", unit: "m", unitPriceBani: 33_333n },
  ];

  async function submitted(type: "residential" | "commercial", at: typeof deps = deps) {
    const opportunityId = await opportunity(type);
    const { id } = await draftOffer(db, seller, { opportunityId }, deps);
    await updateOfferDraft(
      db,
      seller,
      { id, revision: 1, lines: LINES, validUntil: "2027-01-31" },
      deps,
    );
    const { grossBani } = await submitOffer(db, seller, { id, revision: 2 }, at);
    return { opportunityId, id, grossBani };
  }

  const audit = async (entityId: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${entityId} ORDER BY id`,
      )
    ).rows.map((r) => r.action);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = actor(await createUser(db, { role: "admin" }), "admin", PERMISSION_CODES);
    seller = actor(await createUser(db, { role: "sales" }), "sales", SALES);
    manager = actor(await createUser(db, { role: "management" }), "management", MANAGER);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("prices a commercial offer with 20 % VAT per line and freezes it on submission", async () => {
    const { opportunityId, id, grossBani } = await submitted("commercial");
    // 45 000 000 + 83 333 net; VAT 9 000 000 + 16 667.
    expect(grossBani).toBe(54_100_000n);
    const [offer] = await listOffers(db, seller, { opportunityId });
    expect(offer).toMatchObject({
      id,
      number: expect.stringMatching(/^OF-\d{4}$/),
      version: 1,
      status: "submitted",
      buildingType: "commercial",
      documentLocale: "ru",
      netBani: 45_083_333n,
      vatBani: 9_016_667n,
      grossBani: 54_100_000n,
    });
    expect(offer!.lines.map((l) => [l.position, l.netBani, l.vatBani, l.vatRateBp])).toEqual([
      [0, 45_000_000n, 9_000_000n, 2000],
      [1, 83_333n, 16_667n, 2000],
    ]);
    expect((await getOpportunity(db, seller, { id: opportunityId })).stage).toBe("offer");
    expect(await listOffersAwaitingApproval(db, manager)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id, grossBani: 54_100_000n })]),
    );
    // Frozen: no more edits, in the service and in the database.
    await expect(
      updateOfferDraft(db, seller, { id, revision: 3, lines: [] }, deps),
    ).rejects.toMatchObject({ code: "offer_not_draft" });
    await expect(
      db.execute(sql`UPDATE sales.offer SET notes = 'x' WHERE id = ${id}`),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/frozen/) }),
    });
    await expect(
      db.execute(sql`UPDATE sales.offer_line SET net_bani = 1 WHERE offer_id = ${id}`),
    ).rejects.toThrow();
    expect(await audit(id)).toEqual([
      "sales.offer.draft",
      "sales.offer.update",
      "sales.offer.submit",
    ]);
  });

  it("prices residential installation with 20 % VAT from 2026-12-30, exempt before (ADR-122)", async () => {
    const before = { ...deps, now: () => new Date("2026-12-29T21:00:00Z") };
    expect((await submitted("residential", before)).grossBani).toBe(45_083_333n);
    // 00:30 in Chisinau on the 30th.
    const from = { ...deps, now: () => new Date("2026-12-29T22:30:00Z") };
    expect((await submitted("residential", from)).grossBani).toBe(54_100_000n);
  });

  it("refuses to submit without lines, without the client's specification, or when stale", async () => {
    const noSpec = await opportunity("commercial", false);
    const a = await draftOffer(db, seller, { opportunityId: noSpec }, deps);
    await expect(submitOffer(db, seller, { id: a.id, revision: 1 }, deps)).rejects.toMatchObject({
      code: "offer_empty",
    });
    await updateOfferDraft(db, seller, { id: a.id, revision: 1, lines: LINES }, deps);
    await expect(submitOffer(db, seller, { id: a.id, revision: 1 }, deps)).rejects.toMatchObject({
      code: "stale_offer",
    });
    await expect(submitOffer(db, seller, { id: a.id, revision: 2 }, deps)).rejects.toMatchObject({
      code: "spec_required",
    });
    // A free offer can't be approved (milestones are positive), so it can't be submitted.
    const free = await opportunity("commercial");
    const f = await draftOffer(db, seller, { opportunityId: free }, deps);
    await updateOfferDraft(
      db,
      seller,
      {
        id: f.id,
        revision: 1,
        lines: [{ description: "Gift", quantity: "1", unit: "pcs", unitPriceBani: 0n }],
      },
      deps,
    );
    await expect(submitOffer(db, seller, { id: f.id, revision: 2 }, deps)).rejects.toMatchObject({
      code: "offer_zero_total",
    });
    // The database refuses an offer that starts priced, and a contract without its plan.
    await expect(
      db.execute(sql`INSERT INTO sales.offer (id, opportunity_id, number, version, status, building_type, document_locale, created_by, updated_by)
        VALUES (${newId()}, ${free}, 'OF-9999', 9, 'superseded', 'commercial', 'ro', ${seller.userId}, ${seller.userId})`),
    ).rejects.toThrow();
    // One live offer per opportunity.
    await expect(draftOffer(db, seller, { opportunityId: noSpec }, deps)).rejects.toMatchObject({
      code: "offer_live",
    });
    // A lead has no client yet: its offer needs the building type (ADR-082).
    const { id: lead } = await createLead(
      db,
      seller,
      { title: "Lead", prospectName: "P", prospectPhone: "069000000", source: "phone" },
      deps,
    );
    await expect(draftOffer(db, seller, { opportunityId: lead }, deps)).rejects.toMatchObject({
      code: "building_type_required",
    });
  });

  it("returns a version with a note; the next version keeps the number and lines", async () => {
    const { opportunityId, id } = await submitted("commercial");
    await expect(returnOffer(db, seller, { id, note: "Too high" })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await returnOffer(db, manager, { id, note: "Discount the rails" }, deps);
    const v2 = await draftOffer(db, seller, { opportunityId }, deps);
    expect(v2.version).toBe(2);
    const [second, first] = await listOffers(db, seller, { opportunityId });
    expect(first).toMatchObject({ id, status: "superseded", decisionNote: "Discount the rails" });
    expect(second).toMatchObject({ version: 2, number: first!.number, status: "draft" });
    expect(second!.draftLines).toEqual([
      {
        description: LINES[0]!.description,
        quantity: "1.000",
        unit: "pcs",
        unitPriceBani: "45000000",
      },
      { description: "Guide rail", quantity: "2.500", unit: "m", unitPriceBani: "33333" },
    ]);
    const bell = await listMyNotifications(db, seller);
    expect(bell.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          template: "sales.offer.decided",
          data: expect.objectContaining({ decision: "returned" }),
        }),
      ]),
    );
  });

  it("approves once with milestones that add up: contract, won, event", async () => {
    const { opportunityId, id, grossBani } = await submitted("commercial");
    const half = grossBani / 2n;
    await expect(
      approveOffer(db, manager, {
        id,
        milestones: [{ label: "Advance", amountBani: half, dueKind: "signing" }],
      }),
    ).rejects.toMatchObject({ code: "milestones_total" });
    await expect(
      approveOffer(db, manager, {
        id,
        milestones: [{ label: "Advance", amountBani: grossBani, dueKind: "stage" }],
      }),
    ).rejects.toMatchObject({ code: "milestone_due" });
    const milestones = [
      { label: "Advance", amountBani: half, dueKind: "signing" as const },
      {
        label: "Installed",
        amountBani: grossBani - half,
        dueKind: "stage" as const,
        dueStage: "installation" as const,
      },
    ];
    const both = await Promise.allSettled([
      approveOffer(db, manager, { id, milestones }, deps),
      approveOffer(db, manager, { id, milestones }, deps),
    ]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(both.find((r) => r.status === "rejected")).toMatchObject({
      reason: expect.objectContaining({ code: "opportunity_closed" }),
    });
    const [offer] = await listOffers(db, seller, { opportunityId });
    expect(offer).toMatchObject({ status: "approved", decidedBy: manager.userId });
    expect(offer!.contract).toMatchObject({
      status: "awaiting_registration",
      totalGrossBani: grossBani,
      milestones: [
        { position: 0, label: "Advance", amountBani: half, dueKind: "signing" },
        { position: 1, amountBani: grossBani - half, dueKind: "stage", dueStage: "installation" },
      ],
    });
    expect((await getOpportunity(db, seller, { id: opportunityId })).stage).toBe("won");
    const events = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM platform.outbox WHERE event_type = 'sales.offer.approved.v1' AND aggregate_id = ${id}`,
    );
    expect(events.rows[0]!.n).toBe(1);
    // The database holds the milestone total too, also for a contract with no plan at all.
    await expect(
      db.transaction(async (tx) => {
        const v = await tx.execute<{ id: string }>(
          sql`SELECT id FROM sales.offer WHERE status = 'approved' LIMIT 1`,
        );
        await tx.execute(sql`INSERT INTO sales.sales_contract (id, offer_id, opportunity_id, client_id, building_id, total_gross_bani, created_by)
          SELECT ${newId()}, o.id, o.opportunity_id, p.client_id, p.building_id, o.gross_bani, ${manager.userId}
            FROM sales.offer o JOIN sales.opportunity p ON p.id = o.opportunity_id WHERE o.id = ${v.rows[0]!.id}`);
      }),
    ).rejects.toThrow();
    await expect(
      db.execute(
        sql`UPDATE sales.contract_milestone SET amount_bani = amount_bani + 1 WHERE contract_id = ${offer!.contract!.id} AND position = 0`,
      ),
    ).rejects.toThrow();
  });

  it("tells whoever approves about a submitted offer, once per event", async () => {
    const { opportunityId, id } = await submitted("residential");
    const [row] = (
      await db.execute<{ event_id: string; payload: unknown }>(
        sql`SELECT event_id, payload FROM platform.outbox WHERE event_type = 'sales.offer.submitted.v1' AND aggregate_id = ${id}`,
      )
    ).rows;
    const worker = systemActor("worker:sales.notify-offer-submitted", ["sales.offer.approve"], {
      requestId: newId(),
    });
    const job = { eventId: row!.event_id, payload: row!.payload };
    expect(await notifyOfferSubmitted(db, worker, job)).toBe("notified");
    expect(await notifyOfferSubmitted(db, worker, job)).toBe("duplicate");
    const bell = await listMyNotifications(db, manager);
    expect(bell.items.filter((i) => i.template === "sales.offer.submitted")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ data: expect.objectContaining({ opportunityId }) }),
      ]),
    );
  });

  it("renders a submitted version's PDF once, in the client's language", async () => {
    const { opportunityId, id } = await submitted("residential");
    const storage = createFakeStorage();
    const renderer = createFakePdfRenderer();
    const worker = systemActor("worker:sales.offer.render-pdf", ["sales.read", "register.read"], {
      requestId: newId(),
    });
    const pdfDeps = { storage, renderer, vat: vatPolicy, supplier: supplierDetails };
    // No company details yet: nothing to print.
    expect(await renderOfferPdf(db, worker, pdfDeps, { offerId: id })).toBe("no_supplier");
    await saveCompanyProfile(db, admin, {
      legalName: "SRL „Test Lift”",
      idno: "1003600000001",
      officeAddress: "mun. Chișinău, str. Test 1",
      legalAddress: "mun. Chișinău, str. Test 2",
      signerName: "Test S.",
    });
    expect(await renderOfferPdf(db, worker, pdfDeps, { offerId: id })).toBe("rendered");
    expect(await renderOfferPdf(db, worker, pdfDeps, { offerId: id })).toBe("already_rendered");
    const html = renderer.rendered[0]!;
    expect(html).toContain("КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ");
    expect(html).toContain("Fără TVA");
    const [offer] = await listOffers(db, seller, { opportunityId });
    expect(offer!.pdfFileId).toEqual(expect.any(String));
    // A draft has no PDF.
    const other = await opportunity("commercial");
    const draft = await draftOffer(db, seller, { opportunityId: other }, deps);
    expect(await renderOfferPdf(db, worker, pdfDeps, { offerId: draft.id })).toBe("not_submitted");
    // A first version is valid for 30 days by default.
    expect((await listOffers(db, seller, { opportunityId: other }))[0]!.validUntil).toBe(
      "2027-01-12",
    );
  });
});
