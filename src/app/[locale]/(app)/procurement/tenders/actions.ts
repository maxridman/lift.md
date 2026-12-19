"use server";

import { z } from "zod";

import { runAction } from "@/modules/identity";
import {
  addRuleSchema,
  addTenderRule,
  decideTender,
  decideTenderSchema,
  requestTenderSync,
  saveParticipation,
  saveParticipationSchema,
  setRuleActiveSchema,
  setTenderRuleActive,
  updateTenderSettings,
  updateTenderSettingsSchema,
} from "@/modules/tenders";
import { getDb } from "@/platform/db";

/* Server actions for the tenders pages (ADR-095); each service authorizes again. */

const TENDERS = { revalidate: ["/[locale]/procurement/tenders"] } as const;

export async function decideTenderAction(raw: unknown) {
  return runAction(raw, decideTenderSchema, (ctx, i) => decideTender(getDb(), ctx, i), {
    ...TENDERS,
    name: "tenders.decide",
  });
}

export async function saveParticipationAction(raw: unknown) {
  return runAction(raw, saveParticipationSchema, (ctx, i) => saveParticipation(getDb(), ctx, i), {
    ...TENDERS,
    name: "tenders.saveParticipation",
  });
}

export async function updateTenderSettingsAction(raw: unknown) {
  return runAction(
    raw,
    updateTenderSettingsSchema,
    (ctx, i) => updateTenderSettings(getDb(), ctx, i),
    { ...TENDERS, name: "tenders.updateSettings" },
  );
}

export async function addTenderRuleAction(raw: unknown) {
  return runAction(raw, addRuleSchema, (ctx, i) => addTenderRule(getDb(), ctx, i), {
    ...TENDERS,
    name: "tenders.addRule",
  });
}

export async function setTenderRuleActiveAction(raw: unknown) {
  return runAction(raw, setRuleActiveSchema, (ctx, i) => setTenderRuleActive(getDb(), ctx, i), {
    ...TENDERS,
    name: "tenders.setRuleActive",
  });
}

export async function requestTenderSyncAction(raw: unknown) {
  return runAction(raw, z.object({}), (ctx) => requestTenderSync(getDb(), ctx), {
    ...TENDERS,
    name: "tenders.requestSync",
  });
}
