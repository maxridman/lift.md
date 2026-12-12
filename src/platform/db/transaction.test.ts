import { describe, expect, it } from "vitest";

import { postgresError } from "./transaction";

describe("postgresError", () => {
  it("finds the SQLSTATE and constraint on the error or a wrapped cause", () => {
    const pg = Object.assign(new Error("dup"), { code: "23505", constraint: "client_idno_unique" });
    expect(postgresError(pg)).toEqual({ code: "23505", constraint: "client_idno_unique" });
    const wrapped = new Error("Failed query", { cause: new Error("x", { cause: pg }) });
    expect(postgresError(wrapped)).toEqual({ code: "23505", constraint: "client_idno_unique" });
  });

  it("ignores errors without a SQLSTATE", () => {
    expect(postgresError(new Error("plain"))).toBeUndefined();
    expect(
      postgresError(Object.assign(new Error("node"), { code: "ECONNREFUSED" })),
    ).toBeUndefined();
    expect(postgresError(null)).toBeUndefined();
  });
});
