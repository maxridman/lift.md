import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { describeBuildings, describeClients, describeContracts } from "@/modules/register";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { sortByLabel } from "@/ui";

/** The signed-in actor with sales.read; without it the sales pages do not exist. */
export async function salesReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "sales.read")) notFound();
  return actor;
}

/** Names of people who see sales (owners, authors in the history). */
export async function salesNames(actor: ActorContext): Promise<Map<string, string>> {
  const staff = await listStaff(getDb(), actor, { permission: "sales.read" });
  return new Map(staff.map((s) => [s.id, s.name]));
}

/** People an opportunity can be given to (sales.write), for writers' pickers. */
export async function ownerOptions(actor: ActorContext) {
  if (!can(actor, "sales.write")) return [];
  const staff = await listStaff(getDb(), actor, { permission: "sales.write" });
  return sortByLabel(staff.map((s) => ({ value: s.id, label: s.name })));
}

export interface SiteLabel {
  clientName: string;
  /** "Client · street, locality". */
  label: string;
}

/** Labels of the given buildings (register.read; else empty). */
export async function siteLabels(
  actor: ActorContext,
  buildingIds: readonly string[],
): Promise<Map<string, SiteLabel>> {
  const ids = [...new Set(buildingIds)];
  if (!can(actor, "register.read") || ids.length === 0) return new Map();
  const rows = await describeBuildings(getDb(), actor, { ids });
  return new Map(
    rows.map((b) => [
      b.id,
      { clientName: b.clientName, label: `${b.clientName} · ${b.addressLine}, ${b.locality}` },
    ]),
  );
}

/** Every active building for the client and building picker (writers only). */
export async function siteOptions(actor: ActorContext) {
  if (!can(actor, "sales.write") || !can(actor, "register.read")) return [];
  const rows = await describeBuildings(getDb(), actor);
  return rows.map((b) => ({
    value: `${b.clientId}:${b.id}`,
    label: `${b.clientName} · ${b.addressLine}`,
    hint: b.locality,
  }));
}

/** Client and building choices for a contract made by hand (Legal holds register.read, ADR-082). */
export async function contractSiteOptions(actor: ActorContext) {
  if (!can(actor, "register.read")) return [];
  const rows = await describeBuildings(getDb(), actor);
  return rows.map((b) => ({
    value: `${b.clientId}:${b.id}`,
    label: `${b.clientName} · ${b.addressLine}`,
    hint: b.locality,
  }));
}

/** The signed-in actor with sales.contract.read (contracts and milestones pages, M6 phase 7). */
export async function contractsReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "sales.contract.read")) notFound();
  return actor;
}

/** Client names and register contract numbers for contract lists (register.read; else empty). */
export async function contractLabels(
  actor: ActorContext,
  clientIds: readonly string[],
  registerContractIds: readonly string[],
): Promise<{ clients: Map<string, string>; numbers: Map<string, string> }> {
  if (!can(actor, "register.read")) return { clients: new Map(), numbers: new Map() };
  const db = getDb();
  const [clients, contracts] = await Promise.all([
    clientIds.length ? describeClients(db, actor, { ids: [...new Set(clientIds)] }) : [],
    registerContractIds.length
      ? describeContracts(db, actor, { ids: [...new Set(registerContractIds)] })
      : [],
  ]);
  return {
    clients: new Map(clients.map((c) => [c.id, c.name])),
    numbers: new Map(contracts.map((c) => [c.id, c.number])),
  };
}
