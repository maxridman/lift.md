import { describe, expect, it } from "vitest";

import { cronProblem, parseServerEnv } from "./env";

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

  it("refuses the fake e-Factura in production unless explicitly allowed", () => {
    expect(parseServerEnv({ ...valid, EFACTURA_GATEWAY: "fake" }).EFACTURA_GATEWAY).toBe("fake");
    const prod = { ...valid, NODE_ENV: "production", EFACTURA_GATEWAY: "fake" };
    expect(() => parseServerEnv(prod)).toThrow(/EFACTURA_GATEWAY/);
    expect(parseServerEnv({ ...prod, EFACTURA_ALLOW_FAKE: "1" }).EFACTURA_GATEWAY).toBe("fake");
    expect(parseServerEnv(valid).EFACTURA_GATEWAY).toBe("soap");
  });

  it("reads the migrate-only owner URL and app login, and checks them", () => {
    const env = parseServerEnv(valid);
    expect(env.DATABASE_MIGRATE_URL).toBeUndefined();
    expect(env.DATABASE_APP_LOGIN).toBe("lift_app_login");
    expect(env.DATABASE_APP_PASSWORD).toBeUndefined();

    const set = parseServerEnv({
      ...valid,
      DATABASE_MIGRATE_URL: "postgres://owner:x@db:5432/lift",
      DATABASE_APP_PASSWORD: "a".repeat(32),
      DATABASE_APP_LOGIN: "lift_app_prod",
    });
    expect(set.DATABASE_MIGRATE_URL).toBe("postgres://owner:x@db:5432/lift");
    expect(set.DATABASE_APP_LOGIN).toBe("lift_app_prod");

    expect(() => parseServerEnv({ ...valid, DATABASE_MIGRATE_URL: "http://x" })).toThrow(
      /DATABASE_MIGRATE_URL/,
    );
    expect(() => parseServerEnv({ ...valid, DATABASE_APP_PASSWORD: "short" })).toThrow(
      /DATABASE_APP_PASSWORD/,
    );
    expect(() => parseServerEnv({ ...valid, DATABASE_APP_LOGIN: "Bad Name" })).toThrow(
      /DATABASE_APP_LOGIN/,
    );
    expect(parseServerEnv({ ...valid, DATABASE_MIGRATE_URL: "" }).DATABASE_MIGRATE_URL).toBe(
      undefined,
    );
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

  it("treats an empty CREDENTIALS_MASTER_KEY as unset and refuses a malformed one", () => {
    expect(
      parseServerEnv({ ...valid, CREDENTIALS_MASTER_KEY: "" }).CREDENTIALS_MASTER_KEY,
    ).toBeUndefined();
    expect(() => parseServerEnv({ ...valid, CREDENTIALS_MASTER_KEY: "not a key" })).toThrow(
      /CREDENTIALS_MASTER_KEY/,
    );
    expect(() => parseServerEnv({ ...valid, CREDENTIALS_MASTER_KEY: "1:AAAA" })).toThrow(
      /CREDENTIALS_MASTER_KEY/,
    );
    const key = `1:${Buffer.alloc(32, 7).toString("base64")}`;
    expect(parseServerEnv({ ...valid, CREDENTIALS_MASTER_KEY: key }).CREDENTIALS_MASTER_KEY).toBe(
      key,
    );
  });

  it("defaults the bucket and region and refuses a bad endpoint or bucket name", () => {
    const env = parseServerEnv(valid);
    expect(env.S3_BUCKET).toBe("lift-files");
    expect(env.S3_REGION).toBe("us-east-1");
    expect(env.S3_ENDPOINT).toBeUndefined();
    expect(() => parseServerEnv({ ...valid, S3_ENDPOINT: "ftp://x" })).toThrow(/S3_ENDPOINT/);
    expect(() => parseServerEnv({ ...valid, S3_BUCKET: "Bad_Bucket" })).toThrow(/S3_BUCKET/);
  });

  it("pins the register page to www.asp.gov.md over HTTPS", () => {
    expect(parseServerEnv(valid).ASP_REGISTER_PAGE_URL).toBe(
      "https://www.asp.gov.md/ro/date-deschise/date-statistice/company",
    );
    expect(
      parseServerEnv({ ...valid, ASP_REGISTER_PAGE_URL: "https://www.asp.gov.md/ro/other" })
        .ASP_REGISTER_PAGE_URL,
    ).toBe("https://www.asp.gov.md/ro/other");
    for (const url of [
      "https://evil.example/company",
      "https://asp.gov.md/company",
      "https://www.asp.gov.md.evil.example/company",
      "http://www.asp.gov.md/company",
    ]) {
      expect(() => parseServerEnv({ ...valid, ASP_REGISTER_PAGE_URL: url })).toThrow(
        /ASP_REGISTER_PAGE_URL/,
      );
    }
  });
});

describe("COMPANYDIR_SYNC_CRON", () => {
  it("accepts the default, an empty value and at most hourly schedules", () => {
    expect(parseServerEnv(valid).COMPANYDIR_SYNC_CRON).toBe("0 6 * * *");
    expect(parseServerEnv({ ...valid, COMPANYDIR_SYNC_CRON: "" }).COMPANYDIR_SYNC_CRON).toBe("");
    for (const cron of [
      "0 * * * *",
      "15 6 * * 1",
      "30 2,14 1-28 * 1-5",
      "0 */6 * * *",
      "0 6 */2 1-12/3 0,7",
      "59 23 31 12 7",
    ]) {
      expect(cronProblem(cron), cron).toBeNull();
    }
  });

  it("refuses malformed fields and values out of range", () => {
    for (const cron of [
      "0 6 * *",
      "0 6 * * * *",
      "60 6 * * *",
      "0 24 * * *",
      "0 6 0 * *",
      "0 6 32 * *",
      "0 6 * 13 *",
      "0 6 * 0 *",
      "0 6 * * 8",
      "0 6-3 * * *",
      "0 */0 * * *",
      "0 6 * * MON",
      "0 6,, * * *",
      "0 6 1--2 * *",
      "x y z w v",
    ]) {
      expect(cronProblem(cron), cron).not.toBeNull();
    }
    expect(() => parseServerEnv({ ...valid, COMPANYDIR_SYNC_CRON: "0 25 * * *" })).toThrow(
      /COMPANYDIR_SYNC_CRON/,
    );
  });

  it("refuses a schedule more often than hourly (a minute field that is not one number)", () => {
    for (const cron of ["* * * * *", "*/5 * * * *", "0,30 * * * *", "0-5 6 * * *"]) {
      expect(cronProblem(cron), cron).toMatch(/hourly/);
    }
  });
});
