import { z } from "zod";

/**
 * User interface preferences (docs/FRONTEND-ARCHITECTURE.md section 7).
 * M0 keeps them in the browser: shell prefs in the `ui-prefs` cookie (read by
 * the server, so the first render has no layout jump), table prefs in
 * localStorage. From M1 a database adapter implements the same PrefsStore.
 * Preferences never hold business data or secrets.
 */
export const SHELL_PREFS_COOKIE = "ui-prefs";
const ONE_YEAR_SECONDS = 31_536_000;

export const densitySchema = z.enum(["compact", "comfortable"]);
export type Density = z.infer<typeof densitySchema>;

const shellPrefsSchema = z.object({
  v: z.literal(1),
  sidebarCollapsed: z.boolean(),
  density: densitySchema,
});
export type ShellPrefs = z.infer<typeof shellPrefsSchema>;

const tablePrefsSchema = z.object({
  v: z.literal(1),
  hiddenColumns: z.array(z.string().max(64)).max(64),
  density: densitySchema.optional(),
  pageSize: z.union([z.literal(25), z.literal(50), z.literal(100), z.literal(200)]).optional(),
});
export type TablePrefs = z.infer<typeof tablePrefsSchema>;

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
