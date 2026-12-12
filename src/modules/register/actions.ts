"use server";

import { z } from "zod";

import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";
import { searchLimiter } from "@/platform/http/rate-limit";
import { RateLimited } from "@/platform/problem";

import {
  addBankAccountSchema,
  addContactSchema,
  archiveSchema,
  attachElevatorSchema,
  bankAccountIdSchema,
  cancelUnitSchema,
  contactIdSchema,
  createBuildingSchema,
  createClientSchema,
  createContractSchema,
  createElevatorSchema,
  endCoverageSchema,
  setBuildingTypeSchema,
  setMonthlyFeeSchema,
  terminateContractSchema,
  updateBuildingSchema,
  updateClientSchema,
  updateContactSchema,
  updateContractSchema,
  updateElevatorSchema,
} from "./schemas";
import { issueQrTags, rotateQrTag, rotateQrTagSchema } from "./service/qr";
import { searchRegister } from "./service/search";
import {
  addBankAccount,
  addContact,
  archiveBankAccount,
  archiveClient,
  archiveContact,
  createClient,
  setPrimaryBankAccount,
  updateClient,
  updateContact,
} from "./service/clients";
import {
  createBuilding,
  createElevator,
  setBuildingType,
  updateBuilding,
  updateElevator,
} from "./service/buildings";
import {
  attachElevatorToContract,
  cancelContractUnitEntry,
  createContract,
  endCoverage,
  setMonthlyFee,
  terminateContract,
  updateContract,
} from "./service/contracts";

/**
 * Server actions for the register (docs/API.md section 1). The services
 * authorize, validate again and audit; these only connect the forms to them.
 * Every successful change refreshes the register pages.
 */
const REGISTER = { revalidate: ["/[locale]/register"] } as const;
const db = () => getDb();

export async function createClientAction(raw: unknown) {
  return runAction(raw, createClientSchema, (ctx, i) => createClient(db(), ctx, i), {
    ...REGISTER,
    name: "register.createClient",
  });
}
export async function updateClientAction(raw: unknown) {
  return runAction(raw, updateClientSchema, (ctx, i) => updateClient(db(), ctx, i), {
    ...REGISTER,
    name: "register.updateClient",
  });
}
export async function archiveClientAction(raw: unknown) {
  return runAction(raw, archiveSchema, (ctx, i) => archiveClient(db(), ctx, i), {
    ...REGISTER,
    name: "register.archiveClient",
  });
}
export async function addBankAccountAction(raw: unknown) {
  return runAction(raw, addBankAccountSchema, (ctx, i) => addBankAccount(db(), ctx, i), {
    ...REGISTER,
    name: "register.addBankAccount",
  });
}
export async function setPrimaryBankAccountAction(raw: unknown) {
  return runAction(raw, bankAccountIdSchema, (ctx, i) => setPrimaryBankAccount(db(), ctx, i), {
    ...REGISTER,
    name: "register.setPrimaryBankAccount",
  });
}
export async function archiveBankAccountAction(raw: unknown) {
  return runAction(raw, bankAccountIdSchema, (ctx, i) => archiveBankAccount(db(), ctx, i), {
    ...REGISTER,
    name: "register.archiveBankAccount",
  });
}
export async function addContactAction(raw: unknown) {
  return runAction(raw, addContactSchema, (ctx, i) => addContact(db(), ctx, i), {
    ...REGISTER,
    name: "register.addContact",
  });
}
export async function updateContactAction(raw: unknown) {
  return runAction(raw, updateContactSchema, (ctx, i) => updateContact(db(), ctx, i), {
    ...REGISTER,
    name: "register.updateContact",
  });
}
export async function archiveContactAction(raw: unknown) {
  return runAction(raw, contactIdSchema, (ctx, i) => archiveContact(db(), ctx, i), {
    ...REGISTER,
    name: "register.archiveContact",
  });
}
export async function createBuildingAction(raw: unknown) {
  return runAction(raw, createBuildingSchema, (ctx, i) => createBuilding(db(), ctx, i), {
    ...REGISTER,
    name: "register.createBuilding",
  });
}
export async function updateBuildingAction(raw: unknown) {
  return runAction(raw, updateBuildingSchema, (ctx, i) => updateBuilding(db(), ctx, i), {
    ...REGISTER,
    name: "register.updateBuilding",
  });
}
export async function setBuildingTypeAction(raw: unknown) {
  return runAction(raw, setBuildingTypeSchema, (ctx, i) => setBuildingType(db(), ctx, i), {
    ...REGISTER,
    name: "register.setBuildingType",
  });
}
export async function createElevatorAction(raw: unknown) {
  return runAction(raw, createElevatorSchema, (ctx, i) => createElevator(db(), ctx, i), {
    ...REGISTER,
    name: "register.createElevator",
  });
}
export async function updateElevatorAction(raw: unknown) {
  return runAction(raw, updateElevatorSchema, (ctx, i) => updateElevator(db(), ctx, i), {
    ...REGISTER,
    name: "register.updateElevator",
  });
}
export async function createContractAction(raw: unknown) {
  return runAction(raw, createContractSchema, (ctx, i) => createContract(db(), ctx, i), {
    ...REGISTER,
    name: "register.createContract",
  });
}
export async function updateContractAction(raw: unknown) {
  return runAction(raw, updateContractSchema, (ctx, i) => updateContract(db(), ctx, i), {
    ...REGISTER,
    name: "register.updateContract",
  });
}
export async function attachElevatorAction(raw: unknown) {
  return runAction(raw, attachElevatorSchema, (ctx, i) => attachElevatorToContract(db(), ctx, i), {
    ...REGISTER,
    name: "register.attachElevator",
  });
}
export async function endCoverageAction(raw: unknown) {
  return runAction(raw, endCoverageSchema, (ctx, i) => endCoverage(db(), ctx, i), {
    ...REGISTER,
    name: "register.endCoverage",
  });
}
export async function cancelUnitAction(raw: unknown) {
  return runAction(raw, cancelUnitSchema, (ctx, i) => cancelContractUnitEntry(db(), ctx, i), {
    ...REGISTER,
    name: "register.cancelUnit",
  });
}
export async function setMonthlyFeeAction(raw: unknown) {
  return runAction(raw, setMonthlyFeeSchema, (ctx, i) => setMonthlyFee(db(), ctx, i), {
    ...REGISTER,
    name: "register.setMonthlyFee",
  });
}
export async function terminateContractAction(raw: unknown) {
  return runAction(raw, terminateContractSchema, (ctx, i) => terminateContract(db(), ctx, i), {
    ...REGISTER,
    name: "register.terminateContract",
  });
}

/** Global search over real records (the shell's search box). */
export async function searchRegisterAction(raw: unknown) {
  return runAction(
    raw,
    z.object({ q: z.string().max(200) }),
    (ctx, i) => {
      const wait = searchLimiter.take(ctx.kind === "user" ? ctx.userId : ctx.name);
      if (wait > 0) throw new RateLimited(wait);
      return searchRegister(db(), ctx, i);
    },
    { name: "register.search" },
  );
}

/** QR stickers (docs/ARCHITECTURE.md section 6): replace one sticker, or issue missing ones. */
export async function rotateQrTagAction(raw: unknown) {
  return runAction(raw, rotateQrTagSchema, (ctx, i) => rotateQrTag(db(), ctx, i), {
    ...REGISTER,
    name: "register.rotateQrTag",
  });
}
export async function issueQrTagsAction() {
  return runAction({}, z.object({}), (ctx) => issueQrTags(db(), ctx), {
    ...REGISTER,
    name: "register.issueQrTags",
  });
}
