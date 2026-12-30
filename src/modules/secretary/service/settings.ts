import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listActiveStaff } from "@/modules/identity";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, inTransaction } from "@/platform/db/transaction";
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
import { saveMyFormatSchema, savePersonSchema, saveSettingsSchema } from "../schemas";
import { clock, type ClockDeps, monthStart } from "./clock";

/* Her character and voices are the Global Admin's (ADR-123); a format is set by the person themselves or by the Global Admin. */
const MANAGE = "secretary.manage" as const;
const CALL = "secretary.call" as const;
const UNANSWERED_SHOWN = 100;

export type SecretarySettings = Omit<SettingsRow, "id" | "voiceId" | "updatedBy" | "updatedAt">;
export type PersonSettings = Omit<PersonRow, "updatedBy" | "updatedAt">;
export interface SecretaryOverview {
  settings: SecretarySettings;
  /**
   * All active staff by name, so a format can be set before someone gets the
   * right to call. `format` is null when they get the usual one.
   */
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
  voiceModel: row.voiceModel,
  voiceIdRo: row.voiceIdRo,
  voiceIdRu: row.voiceIdRu,
  voiceIdEn: row.voiceIdEn,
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
  instructions: row.instructions,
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
    listActiveStaff(db, ctx),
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

type Format = Omit<PersonSettings, "userId" | "version">;

/** The audit log is read by more people than may see what a person wrote for her. */
const audited = <T extends { instructions: string | null }>(format: T) => ({
  ...format,
  instructions: format.instructions && `${format.instructions.length} characters`,
});

async function saveFormat(
  tx: DbExecutor,
  ctx: ActorContext,
  input: { userId: string; format: Format; version: number; by: string; now: Date },
): Promise<void> {
  const { userId, format, version, by, now } = input;
  const before = await selectPerson(tx, userId);
  const usual = Object.values(format).every((v) => v === null);
  if (usual && !before && version === 0) return;
  const saved = usual
    ? await deletePersonRow(tx, userId, version)
    : await savePersonRow(tx, { userId, ...format, updatedBy: by, updatedAt: now }, version);
  if (!saved) throw new Conflict("stale");
  await recordAudit(tx, ctx, {
    action: "secretary.person.save",
    entityType: "secretary_person",
    entityId: userId,
    before: before ? audited(personOf(before)) : null,
    after: audited({ userId, ...format }),
  });
}

/** Anyone's format, by the Global Admin; also before the person may call. */
export async function savePersonFormat(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof savePersonSchema>,
  deps: ClockDeps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { version, userId, ...format } = savePersonSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  await inTransaction(db, async (tx) => {
    const staff = await listActiveStaff(tx, ctx);
    if (!staff.some((s) => s.id === userId)) throw new NotFound();
    await saveFormat(tx, ctx, { userId, format, version, by, now: clock(deps) });
  });
}

/** The caller's own format; null when they get the usual one. */
export async function getMyFormat(db: Db, ctx: ActorContext): Promise<PersonSettings | null> {
  authorize(ctx, CALL);
  const row = await selectPerson(db, actingUser(ctx, CALL));
  return row && personOf(row);
}

/** Their own format only: the person comes from the session, never from the input. */
export async function saveMyFormat(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof saveMyFormatSchema>,
  deps: ClockDeps = {},
): Promise<void> {
  authorize(ctx, CALL);
  const { version, ...format } = saveMyFormatSchema.parse(input);
  const userId = actingUser(ctx, CALL);
  await inTransaction(db, (tx) =>
    saveFormat(tx, ctx, { userId, format, version, by: userId, now: clock(deps) }),
  );
}
