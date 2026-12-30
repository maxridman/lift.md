import { z } from "zod";

/**
 * User interface preferences (docs/FRONTEND-ARCHITECTURE.md section 7).
 * Signed-in pages keep them per user in `identity.user_preference` (M1); the
 * `ui-prefs` cookie stays as a first-paint cache for the shell, and the
 * preview (no users) keeps table prefs in localStorage. The schemas below
 * validate every value both in the browser and on the server.
 * Preferences never hold business data or secrets.
 */
export const SHELL_PREFS_COOKIE = "ui-prefs";
const ONE_YEAR_SECONDS = 31_536_000;

export const densitySchema = z.enum(["compact", "comfortable"]);
export type Density = z.infer<typeof densitySchema>;

/** A navigation section id: lowercase and dashes. */
export const navSectionIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const MAX_NAV_SECTIONS = 16;

export const shellPrefsSchema = z.object({
  v: z.literal(1),
  sidebarCollapsed: z.boolean(),
  density: densitySchema,
  /**
   * No longer read (2026-12-14): the menu now opens only the current page's
   * section. Kept so saved preferences still parse; see the PROGRESS delete-zone.
   */
  navSections: z
    .record(navSectionIdSchema, z.boolean())
    .refine((s) => Object.keys(s).length <= MAX_NAV_SECTIONS)
    .optional(),
});
export type ShellPrefs = z.infer<typeof shellPrefsSchema>;

export const tablePrefsSchema = z.object({
  v: z.literal(1),
  hiddenColumns: z.array(z.string().max(64)).max(64),
  density: densitySchema.optional(),
  pageSize: z.union([z.literal(25), z.literal(50), z.literal(100), z.literal(200)]).optional(),
});
export type TablePrefs = z.infer<typeof tablePrefsSchema>;

export const themeSchema = z.enum(["light", "dark", "system"]);
export type Theme = z.infer<typeof themeSchema>;

/** A DataTable id: lowercase, dots and dashes; no LIKE wildcards. */
export const tableIdSchema = z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/);

const MAX_VALUE_JSON = 12_000;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const shortText = z.string().max(100);
const filterValueSchema = z.union([
  shortText,
  z.array(shortText).max(50),
  z.boolean(),
  z.object({ from: isoDate, to: isoDate.nullable() }),
]);

/** A named search, sort and filter set plus hidden columns, per user and table. */
export const savedViewSchema = z
  .object({
    v: z.literal(1),
    name: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .refine((n) => !/\p{C}/u.test(n)),
    state: z.object({
      q: z.string().max(200),
      sort: z.array(z.object({ id: z.string().max(64), desc: z.boolean() })).max(3),
      filters: z
        .record(z.string().max(64), filterValueSchema)
        .refine((f) => Object.keys(f).length <= 20),
    }),
    hiddenColumns: z.array(z.string().max(64)).max(64),
  })
  // Well under the database's 16 KB check on the stored value.
  .refine((v) => JSON.stringify(v).length <= MAX_VALUE_JSON);
export type SavedView = z.infer<typeof savedViewSchema>;
export const MAX_VIEWS_PER_TABLE = 20;
/** Table and view rows together, per user. */
export const MAX_STORED_PREFERENCES = 200;

/** A start page block's id; which ones exist is the reporting module's (ADR-117). */
const homeBlockIdSchema = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,31}$/);
const MAX_HOME_BLOCKS = 40;

/** A person's own start page: the shown blocks in order, and the ones they hid. */
export const homeLayoutSchema = z.object({
  v: z.literal(1),
  order: z.array(homeBlockIdSchema).max(MAX_HOME_BLOCKS),
  hidden: z.array(homeBlockIdSchema).max(MAX_HOME_BLOCKS),
});
export type HomeLayout = z.infer<typeof homeLayoutSchema>;

/** Everything stored for one user, as the server hands it to the shell. */
export interface UserPreferences {
  shell: ShellPrefs | null;
  theme: Theme | null;
  tables: Record<string, TablePrefs>;
  views: Record<string, SavedView[]>;
}

export const DEFAULT_SHELL_PREFS: ShellPrefs = {
  v: 1,
  sidebarCollapsed: false,
  density: "comfortable",
};
export const DEFAULT_TABLE_PREFS: TablePrefs = { v: 1, hiddenColumns: [] };

function safeParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function encodeShellPrefs(prefs: ShellPrefs): string {
  return encodeURIComponent(JSON.stringify(shellPrefsSchema.parse(prefs)));
}

export function decodeShellPrefs(raw: string | undefined): ShellPrefs {
  if (!raw) return DEFAULT_SHELL_PREFS;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return DEFAULT_SHELL_PREFS;
  }
  const parsed = shellPrefsSchema.safeParse(safeParseJson(decoded));
  return parsed.success ? parsed.data : DEFAULT_SHELL_PREFS;
}

/** A Set-Cookie / document.cookie value. Not HttpOnly: the client writes it. */
export function shellPrefsCookie(prefs: ShellPrefs): string {
  return `${SHELL_PREFS_COOKIE}=${encodeShellPrefs(prefs)}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
}

export function tablePrefsKey(tableId: string): string {
  return `table:${tableId}:v1`;
}

export interface PrefsStore {
  getTable(tableId: string): TablePrefs;
  setTable(tableId: string, prefs: TablePrefs): void;
}

/** Browser adapter; tolerates storage that throws (private mode, quota). */
export function createLocalStorageStore(storage: Storage): PrefsStore {
  return {
    getTable(tableId) {
      let raw: string | null = null;
      try {
        raw = storage.getItem(tablePrefsKey(tableId));
      } catch {
        return DEFAULT_TABLE_PREFS;
      }
      if (raw === null) return DEFAULT_TABLE_PREFS;
      const parsed = tablePrefsSchema.safeParse(safeParseJson(raw));
      return parsed.success ? parsed.data : DEFAULT_TABLE_PREFS;
    },
    setTable(tableId, prefs) {
      try {
        storage.setItem(tablePrefsKey(tableId), JSON.stringify(tablePrefsSchema.parse(prefs)));
      } catch {
        // Preferences are a convenience; losing one never breaks the page.
      }
    },
  };
}
