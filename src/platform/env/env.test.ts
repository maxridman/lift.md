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

  it("refuses the fake e-Factura in production unless explicitly allowed", () => {
    expect(parseServerEnv({ ...valid, EFACTURA_GATEWAY: "fake" }).EFACTURA_GATEWAY).toBe("fake");
    const prod = { ...valid, NODE_ENV: "production", EFACTURA_GATEWAY: "fake" };
    expect(() => parseServerEnv(prod)).toThrow(/EFACTURA_GATEWAY/);
    expect(parseServerEnv({ ...prod, EFACTURA_ALLOW_FAKE: "1" }).EFACTURA_GATEWAY).toBe("fake");
    expect(parseServerEnv(valid).EFACTURA_GATEWAY).toBe("soap");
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
