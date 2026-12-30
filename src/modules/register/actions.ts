"use server";

import { z } from "zod";

import { getTranslations } from "next-intl/server";

import { runAction } from "@/modules/identity";
import { getPrintJob, listPrinters } from "@/modules/printing";
import { serverEnv } from "@/platform/env";
import { getDb } from "@/platform/db";
import { takeSearch } from "@/platform/http/rate-limit";
import { RateLimited } from "@/platform/problem";

import {
  addElevatorSerialSchema,
  addBankAccountSchema,
  addContactSchema,
  archiveSchema,
  bankAccountIdSchema,
  contactIdSchema,
  createBuildingSchema,
  createClientFormSchema,
  createContractSchema,
  createElevatorSchema,
  setElevatorLinkUpsSchema,
  updateBuildingSchema,
  updateClientSchema,
  updateContactSchema,
  updateElevatorSchema,
  locationTargetSchema,
  setLocationSchema,
} from "./schemas";
import {
  issueQrTags,
  printQrLabels,
  printQrLabelsSchema,
  rotateQrTag,
  rotateQrTagSchema,
} from "./service/qr";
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
  updateBuilding,
  updateElevator,
} from "./service/buildings";
import { createContract } from "./service/contracts";
import { setElevatorLinkUps } from "./service/link-ups";
import { addElevatorSerial } from "./service/serial";
import { setElevatorPhoto, setElevatorPhotoSchema } from "./service/photos";
import {
  attachContractFiles,
  attachContractFilesSchema,
  contractFileRefSchema,
  previewContractFiles,
  previewContractFilesSchema,
  removeContractFile,
  setContractSignedCopy,
  setSignedCopySchema,
} from "./service/contract-files";
import {
  clearLocation,
  markLocationChecked,
  requestPinLookup,
  setLocation,
} from "./service/locations";

/**
 * Server actions for the register (docs/API.md section 1). The services
 * authorize, validate again and audit; these only connect the forms to them.
 * Every successful change refreshes the register pages.
 */
const REGISTER = { revalidate: ["/[locale]/register"] } as const;
const db = () => getDb();

export async function createClientAction(raw: unknown) {
  return runAction(raw, createClientFormSchema, (ctx, i) => createClient(db(), ctx, i), {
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
export async function searchRegisterAction(raw: unknown) {
  return runAction(
    raw,
    z.object({ q: z.string().max(200) }),
    (ctx, i) => {
      const wait = takeSearch(ctx);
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

/** Label printers to send stickers to (ADR-072): the enabled ones, for the picker. */
export async function printerChoicesAction() {
  return runAction(
    {},
    z.object({}),
    async (ctx) =>
      (await listPrinters(db(), ctx))
        .filter((p) => p.enabled)
        .map((p) => ({ id: p.id, name: p.name, status: p.status })),
    { name: "register.printerChoices" },
  );
}

/** Sends stickers to a label printer as one job (ADR-072); Romanian, like the A4 sheet. */
export async function sendQrLabelsToPrinterAction(raw: unknown) {
  return runAction(
    raw,
    printQrLabelsSchema,
    async (ctx, i) => {
      const env = serverEnv();
      const t = await getTranslations({ locale: "ro", namespace: "register.qr" });
      return printQrLabels(db(), ctx, i, {
        origin: env.QR_BASE_URL,
        phone: env.SERVICE_PHONE ?? null,
        entranceLabel: t("entrance"),
      });
    },
    { name: "register.sendQrLabelsToPrinter" },
  );
}

/** Where a sent sticker job is now (its sender, or a printer admin). */
export async function printJobStatusAction(raw: unknown) {
  return runAction(raw, z.object({ id: z.uuid() }), (ctx, i) => getPrintJob(db(), ctx, i.id), {
    name: "register.printJobStatus",
  });
}

/** Building pins (ADR-071): set or move, confirm, remove, and "Find missing pins". */
const MAP = { revalidate: ["/[locale]/register", "/[locale]/m"] } as const;
export async function setLocationAction(raw: unknown) {
  return runAction(raw, setLocationSchema, (ctx, i) => setLocation(db(), ctx, i), {
    ...MAP,
    name: "register.setLocation",
  });
}
export async function markLocationCheckedAction(raw: unknown) {
  return runAction(raw, locationTargetSchema, (ctx, i) => markLocationChecked(db(), ctx, i), {
    ...MAP,
    name: "register.markLocationChecked",
  });
}
export async function clearLocationAction(raw: unknown) {
  return runAction(raw, locationTargetSchema, (ctx, i) => clearLocation(db(), ctx, i), {
    ...MAP,
    name: "register.clearLocation",
  });
}
export async function requestPinLookupAction() {
  return runAction({}, z.object({}), (ctx) => requestPinLookup(db(), ctx), {
    ...MAP,
    name: "register.requestPinLookup",
  });
}

/** The lift's photo (2026-12-14): set, replace or remove, from a phone or the register page. */
export async function setElevatorPhotoAction(raw: unknown) {
  return runAction(raw, setElevatorPhotoSchema, (ctx, i) => setElevatorPhoto(db(), ctx, i), {
    ...MAP,
    name: "register.setElevatorPhoto",
  });
}

/** A missing serial number, from a phone or the register page (2026-12-30). */
export async function addElevatorSerialAction(raw: unknown) {
  return runAction(raw, addElevatorSerialSchema, (ctx, i) => addElevatorSerial(db(), ctx, i), {
    ...MAP,
    name: "register.addElevatorSerial",
  });
}

/** The dispatcher link and UPS of a lift (ADR-118), from a phone or the register page. */
export async function setElevatorLinkUpsAction(raw: unknown) {
  return runAction(raw, setElevatorLinkUpsSchema, (ctx, i) => setElevatorLinkUps(db(), ctx, i), {
    ...MAP,
    name: "register.setElevatorLinkUps",
  });
}

/** Contract files (ADR-101): the contract page card and Register > Import > Contract files. */
export async function attachContractFilesAction(raw: unknown) {
  return runAction(raw, attachContractFilesSchema, (ctx, i) => attachContractFiles(db(), ctx, i), {
    ...REGISTER,
    name: "register.attachContractFiles",
  });
}

export async function setContractSignedCopyAction(raw: unknown) {
  return runAction(raw, setSignedCopySchema, (ctx, i) => setContractSignedCopy(db(), ctx, i), {
    ...REGISTER,
    name: "register.setContractSignedCopy",
  });
}

export async function removeContractFileAction(raw: unknown) {
  return runAction(raw, contractFileRefSchema, (ctx, i) => removeContractFile(db(), ctx, i), {
    ...REGISTER,
    name: "register.removeContractFile",
  });
}

/** Reads only: which dropped file goes to which contract. */
export async function previewContractFilesAction(raw: unknown) {
  return runAction(
    raw,
    previewContractFilesSchema,
    (ctx, i) => previewContractFiles(db(), ctx, i),
    {
      name: "register.previewContractFiles",
    },
  );
}
