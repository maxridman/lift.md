import type { TestProject } from "vitest/node";

import { runMigrations } from "../../scripts/migrate";
import { adminQuery, testDatabaseUrl, uniqueName, withDatabase } from "./pg-admin";

/**
 * Migrates one template database per test run; test files copy it with
 * createMigratedDatabase(). The name is unique per run so parallel runs on
 * one server (two CI jobs, a developer and a watcher) never share a template.
 */
let template: string | undefined;

export async function setup(project: TestProject): Promise<void> {
  if (!testDatabaseUrl) return;
  template = uniqueName("lift_it_tpl");
  await adminQuery(`CREATE DATABASE ${template}`);
  try {
    await runMigrations(withDatabase(testDatabaseUrl, template));
  } catch (error) {
    await adminQuery(`DROP DATABASE IF EXISTS ${template} WITH (FORCE)`);
    template = undefined;
    throw error;
  }
  project.provide("templateDatabase", template);
}

export async function teardown(): Promise<void> {
  if (!template) return;
  await adminQuery(`DROP DATABASE IF EXISTS ${template} WITH (FORCE)`);
}

declare module "vitest" {
  export interface ProvidedContext {
    templateDatabase: string;
  }
}
