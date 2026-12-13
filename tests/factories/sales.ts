import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { demoIdno } from "../../scripts/seed/demo-register";
import { vatPolicy } from "../../src/composition";
import { createBuilding, createClient } from "../../src/modules/register";
import {
  approveOffer,
  createLead,
  draftOffer,
  listOffers,
  qualifyOpportunity,
  receiveSpec,
  requestSpec,
  submitOffer,
  updateOfferDraft,
} from "../../src/modules/sales";
import type { UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";

type Milestones = Parameters<typeof approveOffer>[2]["milestones"];

/**
 * An approved offer on a fresh client's building (integration tests, M6):
 * lead, qualification, a received vendor specification, one priced line,
 * submission and approval by `approver`. `milestones` gets the gross total;
 * by default one advance due on signing.
 */
export async function approvedOffer(
  db: NodePgDatabase,
  actors: { admin: UserActor; seller: UserActor; approver: UserActor },
  options: {
    n: number;
    now: Date;
    type?: "residential" | "commercial";
    milestones?: (grossBani: bigint) => Milestones;
  },
) {
  const { seller, approver } = actors;
  const deps = { now: () => options.now, vat: vatPolicy };
  const submitted = await submittedOffer(db, actors, options);
  const { id, grossBani } = submitted;
  const milestones = options.milestones
    ? options.milestones(grossBani)
    : [{ label: "Advance", amountBani: grossBani, dueKind: "signing" as const }];
  await approveOffer(db, approver, { id, milestones }, deps);
  const [offer] = await listOffers(db, seller, { opportunityId: submitted.opportunityId });
  return {
    opportunityId: submitted.opportunityId,
    offerId: id,
    offerNumber: offer!.number,
    contractId: offer!.contract!.id,
    clientId: submitted.clientId,
    buildingId: submitted.buildingId,
    grossBani,
  };
}

/** The same up to submission: an offer awaiting approval, no contract. */
export async function submittedOffer(
  db: NodePgDatabase,
  actors: { admin: UserActor; seller: UserActor },
  options: { n: number; now: Date; type?: "residential" | "commercial" },
) {
  const { admin, seller } = actors;
  const deps = { now: () => options.now, vat: vatPolicy };
  const { id: clientId } = await createClient(db, admin, {
    legalName: `Sales Client ${options.n} SRL`,
    legalAddress: "str. Test 2, Chișinău",
    idno: demoIdno(7800 + options.n),
  });
  const { id: buildingId } = await createBuilding(db, admin, {
    clientId,
    type: options.type ?? "commercial",
    addressLine: `str. Vânzări ${options.n}`,
  });
  const { id: opportunityId } = await createLead(
    db,
    seller,
    { title: `Lift ${options.n}`, prospectName: "P" },
    deps,
  );
  await qualifyOpportunity(
    db,
    seller,
    { id: opportunityId, version: 1, clientId, buildingId },
    deps,
  );
  const spec = await requestSpec(
    db,
    seller,
    { opportunityId, vendorName: "Vendor", requirements: "630 kg" },
    deps,
  );
  const fileId = newId();
  await db.execute(sql`
    INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status)
    VALUES (${fileId}, 'files', ${`sales/${fileId}`}, 'spec.pdf', 'application/pdf', 10, ${"d".repeat(64)}, 'sales', ${seller.userId}, 'verified')`);
  await receiveSpec(db, seller, { id: spec.id, fileIds: [fileId] }, deps);
  const { id } = await draftOffer(db, seller, { opportunityId }, deps);
  await updateOfferDraft(
    db,
    seller,
    {
      id,
      revision: 1,
      lines: [{ description: "Elevator", quantity: "1", unit: "pcs", unitPriceBani: 1_000_000n }],
    },
    deps,
  );
  const { grossBani } = await submitOffer(db, seller, { id, revision: 2 }, deps);
  return { id, opportunityId, clientId, buildingId, grossBani };
}
