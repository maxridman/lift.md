"use server";

import { shellPrefsSchema } from "@/platform/prefs";
import { getDb } from "@/platform/db";

import { runAction } from "./auth/run-action";
import {
  deleteSavedView,
  deleteViewSchema,
  homeLayoutInputSchema,
  localeInputSchema,
  saveView,
  saveViewSchema,
  setHomeLayout,
  setOwnLocale,
  setShellPreferences,
  setTablePreferences,
  setThemePreference,
  tablePrefsInputSchema,
  themeInputSchema,
} from "./service/preferences";

/**
 * Server actions for the signed-in user's own preferences (docs/API.md
 * section 1; identity.self.manage). The client keeps its own copy and updates
 * it at once, so nothing is revalidated.
 */
export async function setShellPreferencesAction(raw: unknown) {
  return runAction(
    raw,
    shellPrefsSchema,
    (ctx, input) => setShellPreferences(getDb(), ctx, input),
    {
      name: "identity.setShellPreferences",
    },
  );
}

export async function setThemePreferenceAction(raw: unknown) {
  return runAction(raw, themeInputSchema, (ctx, input) => setThemePreference(getDb(), ctx, input), {
    name: "identity.setThemePreference",
  });
}

export async function setHomeLayoutAction(raw: unknown) {
  return runAction(raw, homeLayoutInputSchema, (ctx, input) => setHomeLayout(getDb(), ctx, input), {
    name: "identity.setHomeLayout",
  });
}

export async function setTablePreferencesAction(raw: unknown) {
  return runAction(
    raw,
    tablePrefsInputSchema,
    (ctx, input) => setTablePreferences(getDb(), ctx, input),
    { name: "identity.setTablePreferences" },
  );
}

export async function saveViewAction(raw: unknown) {
  return runAction(raw, saveViewSchema, (ctx, input) => saveView(getDb(), ctx, input), {
    name: "identity.saveView",
  });
}

export async function deleteViewAction(raw: unknown) {
  return runAction(raw, deleteViewSchema, (ctx, input) => deleteSavedView(getDb(), ctx, input), {
    name: "identity.deleteView",
  });
}

export async function setOwnLocaleAction(raw: unknown) {
  return runAction(raw, localeInputSchema, (ctx, input) => setOwnLocale(getDb(), ctx, input), {
    name: "identity.setOwnLocale",
  });
}
