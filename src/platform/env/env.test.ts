import { describe, expect, it } from "vitest";

import { cronProblem, parseServerEnv } from "./env";

const valid = {
  NODE_ENV: "development",
  DATABASE_URL: "postgres://lift:lift@localhost:5432/lift",
};

describe("parseServerEnv", () => {
  // Phase 5: APP_ENV=production refuses to start with anything that belongs
  // to a demo or a laptop. Error messages name the variables, never values.
  const production = {
    NODE_ENV: "production",
    APP_ENV: "production",
    DATABASE_URL: "postgres://lift_app_login:s3cret-app-password@db.internal:5432/lift",
    DATABASE_MIGRATE_URL: "postgres://postgres:owner-password@db.internal:5432/lift",
    DATABASE_APP_PASSWORD: "p".repeat(32),
    APP_URL: "https://crm.lift.md",
    BETTER_AUTH_SECRET: "b".repeat(40),
    CREDENTIALS_MASTER_KEY: `1:${Buffer.alloc(32, 7).toString("base64")}`,
    SMTP_URL: "smtp://smtp-relay.gmail.com:587",
    MAIL_FROM: "lift.md <no-reply@lift.md>",
    S3_ENDPOINT: "https://storage.railway.app",
    S3_ACCESS_KEY: "tid_realkey",
    S3_SECRET_KEY: "tsec_realsecretvalue",
    GOTENBERG_URL: "http://gotenberg.railway.internal:3000",
    CLIENT_IP_HEADER: "x-real-ip",
  };

  it("starts production when every production rule holds", () => {
    const env = parseServerEnv(production);
    expect(env.APP_ENV).toBe("production");
    expect(parseServerEnv(valid).APP_ENV).toBe("local");
  });

  it.each([
    ["APP_URL", { APP_URL: undefined }],
    ["APP_URL", { APP_URL: "http://crm.lift.md" }],
    ["BETTER_AUTH_SECRET", { BETTER_AUTH_SECRET: undefined }],
    ["CREDENTIALS_MASTER_KEY", { CREDENTIALS_MASTER_KEY: undefined }],
    ["SMTP_URL", { SMTP_URL: undefined }],
    ["SMTP_URL", { SMTP_URL: "smtp://mailpit:1025" }],
    ["SMTP_URL", { SMTP_URL: "smtp://localhost:1025" }],
    ["MAIL_FROM", { MAIL_FROM: undefined }],
    ["EFACTURA_GATEWAY", { EFACTURA_GATEWAY: "fake", EFACTURA_ALLOW_FAKE: "1" }],
    ["S3_ACCESS_KEY", { S3_ACCESS_KEY: "lift-local" }],
    ["S3_SECRET_KEY", { S3_SECRET_KEY: "lift-local-secret" }],
    ["S3_ENDPOINT", { S3_ENDPOINT: undefined }],
    ["DATABASE_URL", { DATABASE_URL: "postgres://postgres:owner-password@db.internal:5432/lift" }],
    ["GOTENBERG_URL", { GOTENBERG_URL: undefined }],
    ["ANTHROPIC_BASE_URL", { ANTHROPIC_BASE_URL: "http://localhost:4011" }],
    ["ELEVENLABS_BASE_URL", { ELEVENLABS_BASE_URL: "http://localhost:4011" }],
    ["ENABLE_UI_PREVIEW", { ENABLE_UI_PREVIEW: "1" }],
    ["QR_BASE_URL", { QR_BASE_URL: "http://qr.lift.md" }],
  ])("refuses production without a safe %s", (name, change) => {
    const source: Record<string, string | undefined> = { ...production, ...change };
    let message = "";
    try {
      parseServerEnv(source);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(name);
    expect(message).not.toMatch(/owner-password|s3cret|lift-local-secret/);
  });

  it("keeps staging and local free of the production rules", () => {
    const relaxed = { ...production, SMTP_URL: "smtp://mailpit:1025", S3_ACCESS_KEY: "lift-local" };
    expect(parseServerEnv({ ...relaxed, APP_ENV: "staging" }).APP_ENV).toBe("staging");
    expect(() => parseServerEnv({ ...relaxed, APP_ENV: "prod" })).toThrow(/APP_ENV/);
  });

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

  it("keeps mail off by default and needs the Google client and master key for Gmail (ADR-065)", () => {
    expect(parseServerEnv(valid).MAIL_GATEWAY).toBe("off");
    const gmail = { ...valid, MAIL_GATEWAY: "gmail" };
    expect(() => parseServerEnv(gmail)).toThrow(/MAIL_GATEWAY/);
    const complete = {
      ...gmail,
      GOOGLE_OAUTH_CLIENT_ID: "123-abc.apps.googleusercontent.com",
      GOOGLE_OAUTH_CLIENT_SECRET: "not-a-real-secret",
      CREDENTIALS_MASTER_KEY: `1:${Buffer.alloc(32, 1).toString("base64")}`,
    };
    expect(parseServerEnv(complete).MAIL_GATEWAY).toBe("gmail");
    expect(() =>
      parseServerEnv({ ...complete, GOOGLE_OAUTH_CLIENT_ID: "https://evil.example" }),
    ).toThrow(/GOOGLE_OAUTH_CLIENT_ID/);
    const prodFake = { ...valid, NODE_ENV: "production", MAIL_GATEWAY: "fake" };
    expect(() => parseServerEnv(prodFake)).toThrow(/MAIL_GATEWAY/);
    expect(parseServerEnv({ ...prodFake, MAIL_ALLOW_FAKE: "1" }).MAIL_GATEWAY).toBe("fake");
  });

  it("needs only the master key for Zoho, and Google's client too for both (ADR-112)", () => {
    const zoho = { ...valid, MAIL_GATEWAY: "zoho", CREDENTIALS_MASTER_KEY: undefined };
    expect(() => parseServerEnv(zoho)).toThrow(/MAIL_GATEWAY/);
    const key = { CREDENTIALS_MASTER_KEY: `1:${Buffer.alloc(32, 1).toString("base64")}` };
    expect(parseServerEnv({ ...zoho, ...key }).MAIL_GATEWAY).toBe("zoho");
    expect(() => parseServerEnv({ ...zoho, ...key, MAIL_GATEWAY: "gmail,zoho" })).toThrow(
      /MAIL_GATEWAY/,
    );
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
