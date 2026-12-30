import { z } from "zod";

import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import {
  type HomeLayout,
  homeLayoutSchema,
  MAX_STORED_PREFERENCES,
  MAX_VIEWS_PER_TABLE,
  type SavedView,
  savedViewSchema,
  type ShellPrefs,
  shellPrefsSchema,
  tableIdSchema,
  type TablePrefs,
  tablePrefsSchema,
  themeSchema,
  type UserPreferences,
} from "@/platform/prefs";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import { recordAudit } from "@/modules/audit";

import {
  countOtherViews,
  countStoredRows,
  deletePreference,
  lockUserPreferences,
  selectPreference,
  selectPreferences,
  updateUserLocale,
  upsertPreference,
} from "../db/preferences";
import { LOCALES } from "../schemas";

/**
 * A user's own interface preferences and saved table views
 * (docs/FRONTEND-ARCHITECTURE.md section 7; M1 phase 7). Every function needs
 * `identity.self.manage` and works only on the signed-in user's own rows: no
 * function takes a user id. A worker or CLI has no preferences. Interface
 * settings are not business records and are not audited (docs/SECURITY.md
 * section 8); the language is, because it also decides the language of the
 * user's emails. Table and view rows are capped per user. Stored values are
 * re-validated on read; a corrupt or outdated row is ignored.
 */
const SELF = "identity.self.manage" satisfies PermissionCode;

interface Deps {
  now?: () => Date;
}

const SHELL_KEY = "shell";
const THEME_KEY = "theme";
const HOME_KEY = "home";

export const themeInputSchema = z.object({ theme: themeSchema });
export const tablePrefsInputSchema = z.object({ tableId: tableIdSchema, prefs: tablePrefsSchema });
export const saveViewSchema = z.object({ tableId: tableIdSchema, view: savedViewSchema });
export const deleteViewSchema = z.object({
  tableId: tableIdSchema,
  name: z.string().trim().min(1).max(50),
});
/** Null goes back to the arrangement the person's work starts with. */
export const homeLayoutInputSchema = z.object({ layout: homeLayoutSchema.nullable() });
export const localeInputSchema = z.object({ locale: z.enum(LOCALES) });

function selfId(ctx: ActorContext): string {
  authorize(ctx, SELF);
  if (ctx.kind !== "user") throw new Forbidden(SELF);
  return ctx.userId;
}

const now = (deps: Deps) => (deps.now ?? (() => new Date()))();
const viewKey = (tableId: string, name: string) => `${tableId}:${name}`;

export async function getPreferences(db: Db, ctx: ActorContext): Promise<UserPreferences> {
  const userId = selfId(ctx);
  const out: UserPreferences = { shell: null, theme: null, tables: {}, views: {} };
  for (const row of await selectPreferences(db, userId)) {
    if (row.scope === "ui" && row.key === SHELL_KEY) {
      const parsed = shellPrefsSchema.safeParse(row.value);
      if (parsed.success) out.shell = parsed.data;
    } else if (row.scope === "ui" && row.key === THEME_KEY) {
      const parsed = themeSchema.safeParse(row.value);
      if (parsed.success) out.theme = parsed.data;
    } else if (row.scope === "table") {
      const parsed = tablePrefsSchema.safeParse(row.value);
      if (parsed.success && tableIdSchema.safeParse(row.key).success) {
        out.tables[row.key] = parsed.data;
      }
    } else if (row.scope === "view") {
      const tableId = row.key.slice(0, row.key.indexOf(":"));
      const parsed = savedViewSchema.safeParse(row.value);
      if (parsed.success && tableIdSchema.safeParse(tableId).success) {
        (out.views[tableId] ??= []).push(parsed.data);
      }
    }
  }
  for (const list of Object.values(out.views)) list.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export async function setShellPreferences(
  db: Db,
  ctx: ActorContext,
  input: ShellPrefs,
  deps: Deps = {},
): Promise<void> {
  const userId = selfId(ctx);
  const value = shellPrefsSchema.parse(input);
  await upsertPreference(db, userId, "ui", SHELL_KEY, value, now(deps));
}

export async function setThemePreference(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof themeInputSchema>,
  deps: Deps = {},
): Promise<void> {
  const userId = selfId(ctx);
  const { theme } = themeInputSchema.parse(input);
  await upsertPreference(db, userId, "ui", THEME_KEY, theme, now(deps));
}

/** The person's own start page (ADR-117), or null while they keep the default one. */
export async function getHomeLayout(db: DbExecutor, ctx: ActorContext): Promise<HomeLayout | null> {
  const userId = selfId(ctx);
  const parsed = homeLayoutSchema.safeParse(await selectPreference(db, userId, "ui", HOME_KEY));
  return parsed.success ? parsed.data : null;
}

export async function setHomeLayout(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof homeLayoutInputSchema>,
  deps: Deps = {},
): Promise<void> {
  const userId = selfId(ctx);
  const { layout } = homeLayoutInputSchema.parse(input);
  if (layout) await upsertPreference(db, userId, "ui", HOME_KEY, layout, now(deps));
  else await deletePreference(db, userId, "ui", HOME_KEY);
}

export async function setTablePreferences(
  db: Db,
  ctx: ActorContext,
  input: { tableId: string; prefs: TablePrefs },
  deps: Deps = {},
): Promise<void> {
  const userId = selfId(ctx);
  const data = tablePrefsInputSchema.parse(input);
  await db.transaction(async (tx) => {
    await assertRoom(tx, userId, "table", data.tableId);
    await upsertPreference(tx, userId, "table", data.tableId, data.prefs, now(deps));
  });
}

/** Locks the user's rows; refuses a new table or view row beyond the cap. */
async function assertRoom(tx: DbExecutor, userId: string, scope: "table" | "view", key: string) {
  await lockUserPreferences(tx, userId);
  const { total, exists } = await countStoredRows(tx, userId, scope, key);
  if (!exists && total >= MAX_STORED_PREFERENCES) throw new Conflict("too_many_preferences");
}

/** Saves or replaces (same name) a view; at most MAX_VIEWS_PER_TABLE per table. */
export async function saveView(
  db: Db,
  ctx: ActorContext,
  input: { tableId: string; view: SavedView },
  deps: Deps = {},
): Promise<void> {
  const userId = selfId(ctx);
  const { tableId, view } = saveViewSchema.parse(input);
  const key = viewKey(tableId, view.name);
  await db.transaction(async (tx) => {
    await assertRoom(tx, userId, "view", key);
    const others = await countOtherViews(tx, userId, `${tableId}:`, key);
    if (others >= MAX_VIEWS_PER_TABLE) throw new Conflict("too_many_views");
    await upsertPreference(tx, userId, "view", key, view, now(deps));
  });
}

export async function deleteSavedView(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof deleteViewSchema>,
): Promise<void> {
  const userId = selfId(ctx);
  const { tableId, name } = deleteViewSchema.parse(input);
  const removed = await deletePreference(db, userId, "view", viewKey(tableId, name));
  if (removed === 0) throw new NotFound();
}

/** The user's language: the next sign-in opens in it, and emails use it. */
export async function setOwnLocale(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof localeInputSchema>,
  deps: Deps = {},
): Promise<void> {
  const userId = selfId(ctx);
  const { locale } = localeInputSchema.parse(input);
  await db.transaction(async (tx) => {
    const before = await updateUserLocale(tx, userId, locale, now(deps));
    if (before === null) throw new NotFound();
    if (before === locale) return;
    await recordAudit(tx, ctx, {
      action: "identity.user.locale",
      entityType: "user",
      entityId: userId,
      before: { locale: before },
      after: { locale },
    });
  });
}
