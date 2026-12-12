import { Writable } from "node:stream";

import { createLogger, logger, maskIban } from "./logger";

function capture() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString().split("\n").filter(Boolean)) {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });
  return { lines, logger: createLogger({ level: "info", destination }) };
}

describe("logger", () => {
  it("writes JSON with the service name and the message", () => {
    const { lines, logger } = capture();
    logger.info({ requestId: "r1" }, "user created");
    expect(lines[0]).toMatchObject({ msg: "user created", requestId: "r1", service: "lift-ops" });
  });

  it("redacts secrets wherever they appear in the object", () => {
    const { lines, logger } = capture();
    logger.info(
      {
        password: "hunter2",
        token: "t0ken",
        secret: "s3cret",
        headers: { authorization: "Bearer abc", cookie: "session=xyz" },
        body: { newPassword: "np", apiKey: "ak", accessToken: "at" },
        nested: { deeper: { password: "p2" } },
        user: { email: "kept@example.md" },
      },
      "request",
    );
    const text = JSON.stringify(lines[0]);
    for (const leaked of [
      "hunter2",
      "t0ken",
      "s3cret",
      "Bearer abc",
      "session=xyz",
      '"np"',
      '"ak"',
      '"at"',
      '"p2"',
    ]) {
      expect(text).not.toContain(leaked);
    }
    expect(text).toContain("kept@example.md");
  });

  it("serializes errors without their secret fields", () => {
    const { lines, logger } = capture();
    const error = Object.assign(new Error("boom"), { password: "leak" });
    logger.error({ err: error }, "failed");
    const text = JSON.stringify(lines[0]);
    expect(text).toContain("boom");
    expect(text).not.toContain("leak");
  });
});

describe("error serialization", () => {
  it("drops query parameters from Drizzle errors, in the message, the stack and the fields", async () => {
    const { DrizzleQueryError } = await import("drizzle-orm/errors");
    const { lines, logger } = capture();
    const cause = Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
      code: "23505",
    });
    const error = new DrizzleQueryError(
      "insert into platform.integration_credential values ($1, $2)",
      ["efactura", "SUPER-SECRET-PASSWORD"],
      cause,
    );
    logger.error({ err: error }, "failed");
    const text = JSON.stringify(lines[0]);
    expect(text).not.toContain("SUPER-SECRET-PASSWORD");
    expect(text).toContain("Failed query");
    expect(text).toContain("23505");
    expect(text).toContain("duplicate key value");
  });

  it("redacts header-style and snake_case secret keys", () => {
    const { lines, logger } = capture();
    logger.info(
      {
        headers: {
          Authorization: "Bearer zz",
          Cookie: "c=1",
          "x-api-key": "xk",
          "set-cookie": "s=1",
        },
        form: { access_token: "at1", client_secret: "cs1", api_key: "ak1" },
      },
      "headers",
    );
    const text = JSON.stringify(lines[0]);
    for (const leaked of ["Bearer zz", "c=1", "xk", "s=1", "at1", "cs1", "ak1"]) {
      expect(text).not.toContain(leaked);
    }
  });
});

describe("the process logger", () => {
  it("is one shared instance", () => {
    expect(logger()).toBe(logger());
  });
});

describe("maskIban", () => {
  it("keeps the country code and the last four characters", () => {
    expect(maskIban("MD24AG000225100013104168")).toBe("MD••••••••••••••••••4168");
    expect(maskIban("abc")).toBe("•••");
  });
});
