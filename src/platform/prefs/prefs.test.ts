import { describe, expect, it } from "vitest";

import {
  createLocalStorageStore,
  decodeShellPrefs,
  DEFAULT_SHELL_PREFS,
  DEFAULT_TABLE_PREFS,
  encodeShellPrefs,
  homeLayoutSchema,
  savedViewSchema,
  SHELL_PREFS_COOKIE,
  shellPrefsCookie,
  shellPrefsSchema,
  tableIdSchema,
  tablePrefsKey,
  themeSchema,
} from "./prefs";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

describe("shell preferences cookie", () => {
  it("round-trips through encode and decode", () => {
    const prefs = { v: 1 as const, sidebarCollapsed: true, density: "compact" as const };
    expect(decodeShellPrefs(encodeShellPrefs(prefs))).toEqual(prefs);
  });

  it("falls back to defaults for a missing, corrupt or outdated cookie", () => {
    expect(decodeShellPrefs(undefined)).toEqual(DEFAULT_SHELL_PREFS);
    expect(decodeShellPrefs("%%%not-json")).toEqual(DEFAULT_SHELL_PREFS);
    expect(decodeShellPrefs(encodeURIComponent(JSON.stringify({ v: 0, x: 1 })))).toEqual(
      DEFAULT_SHELL_PREFS,
    );
    expect(decodeShellPrefs(encodeURIComponent(JSON.stringify({ v: 1, density: "huge" })))).toEqual(
      DEFAULT_SHELL_PREFS,
    );
  });

  it("builds a Set-Cookie value well under 4 KB with safe attributes", () => {
    const cookie = shellPrefsCookie(DEFAULT_SHELL_PREFS);
    expect(cookie.length).toBeLessThan(4096);
    expect(cookie).toMatch(new RegExp(`^${SHELL_PREFS_COOKIE}=`));
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Max-Age=31536000");
  });
});

describe("table preferences in localStorage", () => {
  it("returns defaults for an unknown table", () => {
    const store = createLocalStorageStore(memoryStorage());
    expect(store.getTable("register.elevators")).toEqual(DEFAULT_TABLE_PREFS);
  });

  it("round-trips per table id under a versioned key", () => {
    const storage = memoryStorage();
    const store = createLocalStorageStore(storage);
    const prefs = {
      v: 1 as const,
      hiddenColumns: ["serial"],
      density: "compact" as const,
      pageSize: 100 as const,
    };
    store.setTable("register.elevators", prefs);
    expect(store.getTable("register.elevators")).toEqual(prefs);
    expect(storage.getItem(tablePrefsKey("register.elevators"))).not.toBeNull();
    expect(store.getTable("register.clients")).toEqual(DEFAULT_TABLE_PREFS);
  });

  it("ignores corrupt stored values", () => {
    const storage = memoryStorage();
    storage.setItem(tablePrefsKey("t"), "{broken");
    expect(createLocalStorageStore(storage).getTable("t")).toEqual(DEFAULT_TABLE_PREFS);
    storage.setItem(tablePrefsKey("t"), JSON.stringify({ v: 1, pageSize: 7 }));
    expect(createLocalStorageStore(storage).getTable("t")).toEqual(DEFAULT_TABLE_PREFS);
  });

  it("survives a storage that throws (private mode, quota)", () => {
    const broken = memoryStorage();
    broken.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    broken.getItem = () => {
      throw new Error("SecurityError");
    };
    const store = createLocalStorageStore(broken);
    expect(() => store.setTable("t", DEFAULT_TABLE_PREFS)).not.toThrow();
    expect(store.getTable("t")).toEqual(DEFAULT_TABLE_PREFS);
  });
});

describe("server-side preference schemas", () => {
  it("keeps folded navigation sections and refuses bad ids or too many", () => {
    const base = { v: 1, sidebarCollapsed: false, density: "comfortable" } as const;
    expect(shellPrefsSchema.safeParse(base).success).toBe(true);
    expect(
      shellPrefsSchema.parse({ ...base, navSections: { finance: false } }).navSections,
    ).toEqual({
      finance: false,
    });
    expect(shellPrefsSchema.safeParse({ ...base, navSections: { "Bad Id": true } }).success).toBe(
      false,
    );
    expect(shellPrefsSchema.safeParse({ ...base, navSections: { finance: "yes" } }).success).toBe(
      false,
    );
    const tooMany = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`s${i}`, true]));
    expect(shellPrefsSchema.safeParse({ ...base, navSections: tooMany }).success).toBe(false);
  });

  it("accepts DataTable ids and refuses LIKE wildcards, spaces and long ids", () => {
    expect(tableIdSchema.safeParse("identity.users").success).toBe(true);
    expect(tableIdSchema.safeParse("register.elevators-v2").success).toBe(true);
    for (const bad of ["", "Users", "a b", "a%b", "a_b", "x".repeat(65), "1abc"]) {
      expect(tableIdSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("validates a saved view and trims its name", () => {
    const view = savedViewSchema.parse({
      v: 1,
      name: "  Mine  ",
      state: {
        q: "lift",
        sort: [{ id: "name", desc: false }],
        filters: { role: ["admin"], active: true, created: { from: "2026-01-01", to: null } },
      },
      hiddenColumns: ["phone"],
    });
    expect(view.name).toBe("Mine");
  });

  it("refuses oversized or malformed saved views", () => {
    const base = { v: 1, name: "x", state: { q: "", sort: [], filters: {} }, hiddenColumns: [] };
    expect(savedViewSchema.safeParse(base).success).toBe(true);
    const bad = [
      { ...base, name: " " },
      { ...base, name: "x".repeat(51) },
      { ...base, name: "a\u202Eb" },
      {
        ...base,
        state: {
          ...base.state,
          filters: Object.fromEntries(
            Array.from({ length: 20 }, (_, i) => [
              `f${i}`,
              Array.from({ length: 50 }, () => "x".repeat(100)),
            ]),
          ),
        },
      },
      { ...base, state: { ...base.state, q: "x".repeat(201) } },
      {
        ...base,
        state: {
          ...base.state,
          sort: Array.from({ length: 4 }, (_, i) => ({ id: `c${i}`, desc: false })),
        },
      },
      { ...base, state: { ...base.state, filters: { d: { from: "yesterday", to: null } } } },
      {
        ...base,
        state: {
          ...base.state,
          filters: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`f${i}`, "x"])),
        },
      },
    ];
    for (const value of bad) expect(savedViewSchema.safeParse(value).success).toBe(false);
  });

  it("knows the three themes", () => {
    expect(themeSchema.options).toEqual(["light", "dark", "system"]);
  });
});

describe("homeLayoutSchema", () => {
  it("takes block ids and refuses anything else or an endless list", () => {
    const layout = { v: 1, order: ["tasks", "topDebtors"], hidden: ["news"] };
    expect(homeLayoutSchema.parse(layout)).toEqual(layout);
    expect(homeLayoutSchema.safeParse({ ...layout, v: 2 }).success).toBe(false);
    expect(homeLayoutSchema.safeParse({ ...layout, order: ["<b>"] }).success).toBe(false);
    const endless = Array.from({ length: 500 }, () => "tasks");
    expect(homeLayoutSchema.safeParse({ ...layout, order: endless }).success).toBe(false);
  });
});
