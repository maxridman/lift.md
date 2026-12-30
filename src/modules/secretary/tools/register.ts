import { z } from "zod";

import { getClient, getElevator, listClientTable, listElevatorTable } from "@/modules/register";
import { getElevatorHistory, listElevatorAssignees } from "@/modules/servicing";
import { can } from "@/platform/actor";

import { findByEar } from "../engine/by-ear";
import { clientLink, elevatorLink, lei, listed, text, tool, unknownRecord } from "./kit";

const said = z.string().trim().min(1).max(120);
export const clientRef = z.string().max(20).describe("Record name from find_client, e.g. client-3");
export const elevatorRef = z
  .string()
  .max(20)
  .describe("Record name from find_elevator, e.g. elevator-7");

const VERDICTS = "verdict: one = use it; several = ask the caller which one; none = not found.";

const NOT_A_CLIENT =
  "Not among the clients. If they may have paid us, call bank_incoming with this name as the payer now, before you answer. company_register tells whether such a firm exists at all.";
/** Entrances that fit an address. */
const PLACES = 8;

export const findClient = tool({
  name: "find_client",
  description: `Finds a client by its spoken name. ${VERDICTS}`,
  input: z.object({ name: said.describe("The name as heard, in any alphabet") }),
  async run(ctx, { name }) {
    const { rows, truncated } = await listClientTable(ctx.db, ctx.actor, {});
    const { verdict, count, found } = findByEar(
      name,
      rows.map((r) => ({ item: r, names: [r.legalName, ...(r.shortName ? [r.shortName] : [])] })),
    );
    const matches = found.map(({ item }) => ({
      client: ctx.refs.of("client", item.id, item.shortName ?? item.legalName),
      name: text(item.legalName),
      short_name: text(item.shortName),
      archived: item.archived,
      buildings: item.buildingCount,
      elevators: item.elevatorCount,
    }));
    if (verdict === "one") ctx.refs.touch(matches[0]!.client);
    return {
      data: {
        verdict,
        count,
        complete: !truncated,
        matches,
        ...(verdict === "none" && { next: NOT_A_CLIENT }),
      },
    };
  },
});

export const clientCard = tool({
  name: "client_card",
  description:
    "A client's card: address, buildings, contracts, contact people (names only), notes. No money.",
  input: z.object({ client: clientRef }),
  async run(ctx, { client }) {
    const known = ctx.refs.find("client", client);
    if (!known) return unknownRecord("client");
    const c = await getClient(ctx.db, ctx.actor, known.id);
    ctx.refs.touch(known.ref);
    return {
      data: {
        name: text(c.legalName),
        short_name: text(c.shortName),
        archived: c.archived,
        legal_address: text(c.legalAddress),
        document_language: c.documentLocale,
        notes: text(c.notes),
        contacts: listed(c.contacts, (p) => ({
          name: text(p.fullName),
          position: text(p.position),
        })),
        buildings: listed(c.buildings, (b) => ({
          address: text(b.addressLine),
          locality: text(b.locality),
          name: text(b.name),
          type: b.type,
          elevators: b.elevatorCount,
        })),
        contracts: listed(c.contracts, (k) => ({
          number: text(k.number),
          kind: k.kind,
          status: k.status,
          from: k.validFrom,
          until: k.validUntil,
        })),
      },
      links: [clientLink(c.id, c.shortName ?? c.legalName)],
    };
  },
});

export const findElevator = tool({
  name: "find_elevator",
  description: `Finds an elevator by address, client or its number. ${VERDICTS} With a client given, lists that client's elevators.`,
  input: z.object({
    text: said
      .optional()
      .describe(
        "Street and number, entrance, or the elevator's own number; numbers in digits. A street alone is fine.",
      ),
    client: clientRef.optional(),
  }),
  async run(ctx, input) {
    const client = input.client ? ctx.refs.find("client", input.client) : null;
    if (input.client && !client) return unknownRecord("client");
    if (!client && !input.text)
      return { data: { error: "Give an address, a number or a client." } };
    const table = await listElevatorTable(ctx.db, ctx.actor, {}, { now: () => ctx.now });
    const rows = client ? table.rows.filter((r) => r.clientId === client.id) : table.rows;
    const show = (r: (typeof rows)[number]) => ({
      elevator: ctx.refs.of("elevator", r.id, `${r.internalCode}, ${r.addressLine}`),
      number: r.internalCode,
      address: text(r.addressLine),
      locality: text(r.locality),
      entrance: text(r.entrance),
      kind: r.kind,
      status: r.status,
      client_name: text(r.clientName),
    });
    if (!input.text) return { data: listed(rows, show, { cut: table.truncated }) };
    const places = rows.map((r) => ({
      item: r,
      names: [
        `${r.addressLine} ${r.entrance ?? ""}`,
        `${r.locality} ${r.addressLine} ${r.entrance ?? ""}`,
        r.internalCode,
        `${r.clientName} ${r.addressLine}`,
      ],
    }));
    const search = (words: string) => findByEar(words, places, { limit: PLACES, address: true });
    const { verdict, count, found } = search(input.text);
    const matches = found.map((f) => show(f.item));
    if (verdict === "one") ctx.refs.touch(matches[0]!.elevator);
    // The street is there, the number is not: say so instead of "no such address".
    const street = verdict === "none" ? input.text.replaceAll(/\d+/g, " ").trim() : "";
    const near = street && street !== input.text ? search(street) : null;
    return {
      data: {
        verdict,
        count,
        complete: !table.truncated,
        matches,
        ...(near?.count && {
          same_street_other_numbers: {
            count: near.count,
            some: near.found.map((f) => show(f.item)),
          },
        }),
      },
    };
  },
});

export const elevatorCard = tool({
  name: "elevator_card",
  description:
    "An elevator's card: address, client, contract, monthly fee, equipment, who services it, and its latest stops, parts and visits.",
  input: z.object({ elevator: elevatorRef }),
  async run(ctx, { elevator }) {
    const known = ctx.refs.find("elevator", elevator);
    if (!known) return unknownRecord("elevator");
    const deps = { now: () => ctx.now };
    const e = await getElevator(ctx.db, ctx.actor, known.id, deps);
    ctx.refs.touch(known.ref);
    const servicing = can(ctx.actor, "servicing.read");
    const [history, people] = servicing
      ? await Promise.all([
          getElevatorHistory(ctx.db, ctx.actor, { elevatorId: e.id, limit: 10 }),
          listElevatorAssignees(ctx.db, ctx.actor, { elevatorId: e.id }),
        ])
      : [null, null];
    return {
      data: {
        number: e.internalCode,
        address: text(e.building?.addressLine),
        locality: text(e.building?.locality),
        building_type: e.building?.type ?? null,
        entrance: text(e.entrance),
        kind: e.kind,
        status: e.status,
        client: e.clientId
          ? ctx.refs.of("client", e.clientId, e.clientName ?? e.internalCode)
          : null,
        client_name: text(e.clientName),
        contract: text(e.contractNumber),
        monthly_fee_lei: lei(e.monthlyFeeBani),
        manufacturer: text(e.manufacturer),
        model: text(e.model),
        capacity_kg: e.capacityKg,
        stops: e.stops,
        commissioned_on: e.commissionedOn,
        dispatcher_link: e.dispatcherLink,
        ups: e.ups,
        serviced_by: people ? people.map((p) => p.name) : "no_access",
        latest_events: history
          ? history.items.map((h) => ({
              kind: h.kind,
              at: h.at,
              until: h.until,
              status: h.status,
              title: text(h.title),
              text: text(h.body),
            }))
          : "no_access",
      },
      links: [elevatorLink(e.id, `${e.internalCode}, ${e.building?.addressLine ?? ""}`)],
    };
  },
});
