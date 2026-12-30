import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, inTransaction } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import {
  deletePersonRow,
  type PersonRow,
  savePersonRow,
  selectCallTotals,
  selectPeople,
  selectPerson,
  selectSettings,
  selectUnanswered,
  type SettingsRow,
  updateSettings,
} from "../db/secretary";
import type { CallLocale } from "../engine/limits";
import { savePersonSchema, saveSettingsSchema } from "../schemas";
import { clock, type ClockDeps, monthStart } from "./clock";

/* Her character, voice and each person's format (ADR-123): the Global Admin only. */
const MANAGE = "secretary.manage" as const;
const CALL = "secretary.call" as const;
const UNANSWERED_SHOWN = 100;

export type SecretarySettings = Omit<SettingsRow, "id" | "updatedBy" | "updatedAt">;
export type PersonSettings = Omit<PersonRow, "updatedBy" | "updatedAt">;
export interface SecretaryOverview {
  settings: SecretarySettings;
  /** Everyone who may call her, by name. `format` is null when they get the usual one. */
  people: { id: string; name: string; format: PersonSettings | null }[];
  unanswered: { id: string; locale: CallLocale; question: string; at: Date }[];
  /** This month: answered calls, their length, questions. */
  totals: { calls: number; seconds: number; questions: number };
}

/** The row without who saved it and when: the audit log says that. */
const settingsOf = (row: SettingsRow): SecretarySettings => ({
  nameRo: row.nameRo,
  nameRu: row.nameRu,
  nameEn: row.nameEn,
  tone: row.tone,
  answerLength: row.answerLength,
  jokes: row.jokes,
  instructions: row.instructions,
  voiceId: row.voiceId,
  speed: row.speed,
  stability: row.stability,
  model: row.model,
  version: row.version,
});
const personOf = (row: PersonRow): PersonSettings => ({
  userId: row.userId,
  language: row.language,
  addressRo: row.addressRo,
  addressRu: row.addressRu,
  addressEn: row.addressEn,
  tone: row.tone,
  answerLength: row.answerLength,
  jokes: row.jokes,
  version: row.version,
});

export async function getSecretaryOverview(
  db: Db,
  ctx: ActorContext,
  deps: ClockDeps = {},
): Promise<SecretaryOverview> {
  authorize(ctx, MANAGE);
  const [settings, formats, unanswered, totals, staff] = await Promise.all([
    selectSettings(db),
    selectPeople(db),
    selectUnanswered(db, UNANSWERED_SHOWN),
    selectCallTotals(db, monthStart(clock(deps))),
    // Only someone who may call her sees who else may.
    can(ctx, CALL) ? listStaff(db, ctx, { permission: CALL }) : [],
  ]);
  const byPerson = new Map(formats.map((f) => [f.userId, personOf(f)]));
  return {
    settings: settingsOf(settings),
    people: staff.map((s) => ({ id: s.id, name: s.name, format: byPerson.get(s.id) ?? null })),
    unanswered: unanswered.map(({ id, locale, question, createdAt }) => ({
      id,
      locale,
      question,
      at: createdAt,
    })),
    totals,
  };
}

/** Takes effect at the next call; the worker sets the provider's engine then. */
export async function saveSecretarySettings(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof saveSettingsSchema>,
  deps: ClockDeps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { version, ...data } = saveSettingsSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  await inTransaction(db, async (tx) => {
    const before = await selectSettings(tx, { lock: true });
    if (before.version !== version) throw new Conflict("stale");
    await updateSettings(tx, { ...data, updatedBy: by, updatedAt: clock(deps) });
    await recordAudit(tx, ctx, {
      action: "secretary.settings.save",
      entityType: "secretary_settings",
      entityId: "1",
      before: settingsOf(before),
      after: { ...data, version: version + 1 },
    });
  });
}

export async function savePersonFormat(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof savePersonSchema>,
  deps: ClockDeps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { version, ...data } = savePersonSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  await inTransaction(db, async (tx) => {
    const staff = await listStaff(tx, ctx, { permission: CALL });
    if (!staff.some((s) => s.id === data.userId)) throw new NotFound();
    const before = await selectPerson(tx, data.userId);
    const row = { ...data, updatedBy: by, updatedAt: clock(deps) };
    const { userId, ...format } = data;
    const usual = Object.values(format).every((v) => v === null);
    if (usual && !before && version === 0) return;
    const saved = usual
      ? await deletePersonRow(tx, userId, version)
      : await savePersonRow(tx, row, version);
    if (!saved) throw new Conflict("stale");
    await recordAudit(tx, ctx, {
      action: "secretary.person.save",
      entityType: "secretary_person",
      entityId: data.userId,
      before: before ? personOf(before) : null,
      after: data,
    });
  });
}
