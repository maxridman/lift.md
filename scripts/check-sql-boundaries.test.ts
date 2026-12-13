import { describe, expect, it } from "vitest";

import { ALLOWED, checkMigration, schemasRead } from "./check-sql-boundaries";

describe("checkMigration", () => {
  it("passes a statement that reads one module", () => {
    expect(
      checkMigration(
        "0099_x.sql",
        "SELECT s.id FROM billing.statement s JOIN billing.statement_version v ON v.id = s.live_version_id",
      ),
    ).toEqual([]);
  });

  it("fails a join across two modules", () => {
    expect(
      checkMigration(
        "0099_x.sql",
        "SELECT 1;\n--> statement-breakpoint\n" +
          "CREATE VIEW reporting.x AS SELECT * FROM billing.statement s JOIN register.client c ON c.id = s.client_id",
      ),
    ).toEqual(["0099_x.sql, statement 2: reads billing, register (use their v_public_* views)"]);
  });

  it("lets reporting read many modules through their published views", () => {
    expect(
      checkMigration(
        "0099_x.sql",
        `CREATE MATERIALIZED VIEW reporting.mv AS
           SELECT * FROM billing.v_public_receivable r JOIN "register"."v_public_client" c ON c.id = r.client_id`,
      ),
    ).toEqual([]);
  });

  it("ignores comments, foreign keys and grants", () => {
    expect(
      schemasRead(`-- reads FROM register.client in a comment
        ALTER TABLE sales.offer ADD FOREIGN KEY (x) REFERENCES identity."user"(id);
        GRANT USAGE ON SCHEMA billing, bank TO lift_readonly;`),
    ).toEqual([]);
  });

  it("skips the migrations decided on purpose, each with its reason", () => {
    const join =
      "SELECT * FROM projects.project p JOIN register.building b ON b.id = p.building_id";
    expect(checkMigration("0033_projects_foundation.sql", join)).toEqual([]);
    expect(Object.values(ALLOWED).every((why) => /^ADR-\d{3}: /.test(why))).toBe(true);
  });
});
