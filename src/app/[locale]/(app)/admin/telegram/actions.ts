"use server";

import { periodLock } from "@/composition";
import { runAction } from "@/modules/identity";
import {
  archiveQuery,
  archiveQuerySchema,
  askQuery,
  askQuerySchema,
  makeQueryTask,
  queryTaskFormSchema,
  solveBlockerSchema,
  solveLaunchBlocker,
  approveTelegramGroup,
  blockTelegramGroup,
  chatDecisionSchema,
  chatIdSchema,
  confirmSuggestion,
  resolveSuggestions,
  resolveSuggestionsSchema,
  confirmSuggestionSchema,
  createLinkCode,
  noInputSchema,
  rejectSuggestion,
  rejectSuggestionSchema,
  unlinkMyTelegram,
  unlinkTelegramUser,
  userIdSchema,
} from "@/modules/telegram";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

const ADMIN = { revalidate: ["/[locale]/admin/telegram"] } as const;
const PROFILE = { revalidate: ["/[locale]/profile"] } as const;
/**
 * Maintenance and Installation Queries (M5 phase 8). Confirming applies the
 * suggestion through servicing, projects or procurement, which need the
 * closed-month lock only composition wires (ADR-025). No idempotency key:
 * the service locks the suggestion and checks its version, so a repeat is
 * answered "already" or refused, never applied twice.
 */
const QUERIES = {
  revalidate: [
    "/[locale]/servicing/queries",
    "/[locale]/projects/queries",
    "/[locale]/servicing",
    "/[locale]/projects",
  ],
} as const;

export async function approveTelegramGroupAction(raw: unknown) {
  return runAction(raw, chatDecisionSchema, (ctx, i) => approveTelegramGroup(getDb(), ctx, i), {
    ...ADMIN,
    name: "telegram.approveTelegramGroup",
  });
}

export async function blockTelegramGroupAction(raw: unknown) {
  return runAction(raw, chatIdSchema, (ctx, i) => blockTelegramGroup(getDb(), ctx, i), {
    ...ADMIN,
    name: "telegram.blockTelegramGroup",
  });
}

export async function unlinkTelegramUserAction(raw: unknown) {
  return runAction(raw, userIdSchema, (ctx, i) => unlinkTelegramUser(getDb(), ctx, i), {
    ...ADMIN,
    name: "telegram.unlinkTelegramUser",
  });
}

export async function createLinkCodeAction(raw: unknown) {
  return runAction(
    raw,
    noInputSchema,
    (ctx) => createLinkCode(getDb(), ctx, { botUsername: serverEnv().TELEGRAM_BOT_USERNAME }),
    { ...PROFILE, name: "telegram.createLinkCode" },
  );
}

export async function unlinkMyTelegramAction(raw: unknown) {
  return runAction(raw, noInputSchema, (ctx) => unlinkMyTelegram(getDb(), ctx), {
    ...PROFILE,
    name: "telegram.unlinkMyTelegram",
  });
}

export async function confirmQueryAction(raw: unknown) {
  return runAction(
    raw,
    confirmSuggestionSchema,
    (ctx, i) => confirmSuggestion(getDb(), ctx, i, { servicing: { periodLock } }),
    { ...QUERIES, name: "telegram.confirmSuggestion" },
  );
}

/** "Resolved" on a query card: every chip in one go (CRM revision 1, remark 7). */
export async function resolveQueryAction(raw: unknown) {
  return runAction(
    raw,
    resolveSuggestionsSchema,
    (ctx, i) => resolveSuggestions(getDb(), ctx, i, { servicing: { periodLock } }),
    { ...QUERIES, name: "telegram.resolveSuggestions" },
  );
}

export async function rejectQueryAction(raw: unknown) {
  return runAction(raw, rejectSuggestionSchema, (ctx, i) => rejectSuggestion(getDb(), ctx, i), {
    ...QUERIES,
    name: "telegram.rejectSuggestion",
  });
}

/** Ask on a query card (CRM revision 2 T3, ADR-090): one question in Telegram; a repeat submit sends nothing more. */
export async function askQueryAction(raw: unknown) {
  return runAction(raw, askQuerySchema, (ctx, i, tx) => askQuery(tx ?? getDb(), ctx, i), {
    ...QUERIES,
    name: "telegram.askQuery",
    idempotency: { scope: "telegram.askQuery" },
  });
}

/** Make Task on a query card (ADR-090). */
export async function makeQueryTaskAction(raw: unknown) {
  return runAction(raw, queryTaskFormSchema, (ctx, i, tx) => makeQueryTask(tx ?? getDb(), ctx, i), {
    revalidate: [...QUERIES.revalidate, "/[locale]/tasks"],
    name: "telegram.makeQueryTask",
    idempotency: { scope: "telegram.makeQueryTask" },
  });
}

/** Close and Archive on a query card (ADR-090); a repeat is refused (already closed). */
export async function archiveQueryAction(raw: unknown) {
  return runAction(raw, archiveQuerySchema, (ctx, i) => archiveQuery(getDb(), ctx, i), {
    ...QUERIES,
    name: "telegram.archiveQuery",
  });
}

/** Solved on a project's launch blocker (ADR-090). */
export async function solveBlockerAction(raw: unknown) {
  return runAction(raw, solveBlockerSchema, (ctx, i) => solveLaunchBlocker(getDb(), ctx, i), {
    revalidate: ["/[locale]/projects", "/[locale]/projects/queries"],
    name: "telegram.solveLaunchBlocker",
  });
}
