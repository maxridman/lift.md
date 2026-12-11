import { describe, expect, it } from "vitest";

import { checkHealth } from "./health";

describe("checkHealth", () => {
  it("is ok with status 200 when the database answers", async () => {
    const result = await checkHealth({ database: async () => true });
    expect(result).toEqual({ httpStatus: 200, body: { status: "ok" } });
  });

  it("is down with status 503 when the database does not answer", async () => {
    const result = await checkHealth({ database: async () => false });
    expect(result).toEqual({ httpStatus: 503, body: { status: "down" } });
  });

  it("treats a throwing probe as down and does not leak the error", async () => {
    const result = await checkHealth({
      database: async () => {
        throw new Error("password authentication failed for user lift");
      },
    });
    expect(result.httpStatus).toBe(503);
    expect(JSON.stringify(result.body)).not.toContain("password");
  });
});
