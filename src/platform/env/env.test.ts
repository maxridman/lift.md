import { describe, expect, it } from "vitest";

import { parseServerEnv } from "./env";

const valid = {
  NODE_ENV: "development",
  DATABASE_URL: "postgres://lift:lift@localhost:5432/lift",
};

describe("parseServerEnv", () => {
  it("accepts a valid environment and applies defaults", () => {
    const env = parseServerEnv(valid);
    expect(env.DATABASE_URL).toBe(valid.DATABASE_URL);
    expect(env.ENABLE_UI_PREVIEW).toBe(false);
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => parseServerEnv({ NODE_ENV: "development" })).toThrow(/DATABASE_URL/);
  });

  it("rejects a DATABASE_URL that is not a postgres URL", () => {
    expect(() => parseServerEnv({ ...valid, DATABASE_URL: "mysql://x@y/z" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("reads ENABLE_UI_PREVIEW=1 as true and anything else as false", () => {
    expect(parseServerEnv({ ...valid, ENABLE_UI_PREVIEW: "1" }).ENABLE_UI_PREVIEW).toBe(true);
    expect(parseServerEnv({ ...valid, ENABLE_UI_PREVIEW: "true" }).ENABLE_UI_PREVIEW).toBe(false);
  });

  it("never echoes secret values in the error message", () => {
    const secret = "postgres-but-not-a-url-s3cr3t";
    try {
      parseServerEnv({ ...valid, DATABASE_URL: secret });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });
});
