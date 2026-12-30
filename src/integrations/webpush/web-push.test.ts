import { createECDH, randomBytes } from "node:crypto";

import { generateRequestDetails, generateVAPIDKeys } from "web-push";

import { createFakePush } from "./fake";
import { createWebPushGateway, PushServiceError } from "./web-push";

const pair = generateVAPIDKeys();
const keys = { ...pair, subject: "https://crm.example" };
const target = { endpoint: "https://fcm.googleapis.com/fcm/send/secret", p256dh: "k", auth: "a" };
const options = { ttlSeconds: 60, urgency: "high" } as const;
const failing = (error: unknown) =>
  createWebPushGateway(keys, { send: () => Promise.reject(error) }).send(target, "{}", options);

describe("createWebPushGateway", () => {
  it("hands the library the address, the message, our keys and a timeout", async () => {
    const send = vi.fn().mockResolvedValue({ statusCode: 201 });
    const answer = await createWebPushGateway(keys, { send }).send(target, "{}", options);
    expect(answer).toEqual({ outcome: "sent" });
    expect(send).toHaveBeenCalledWith(
      { endpoint: target.endpoint, keys: { p256dh: "k", auth: "a" } },
      "{}",
      { vapidDetails: keys, TTL: 60, urgency: "high", timeout: 10_000 },
    );
  });

  it.each([404, 410])("reports a device that is gone on %i", async (statusCode) => {
    expect(await failing({ statusCode })).toEqual({ outcome: "gone" });
  });

  it.each([302, 400, 403, 413])("does not retry %i", async (statusCode) => {
    expect(await failing({ statusCode })).toEqual({ outcome: "refused", status: statusCode });
  });

  it.each([408, 429, 500, 503])("throws on %i, so the job runs again", async (statusCode) => {
    await expect(failing({ statusCode })).rejects.toBeInstanceOf(PushServiceError);
  });

  it("keeps the device's address out of the error", async () => {
    const error = Object.assign(new Error(`connect failed ${target.endpoint}`), {
      endpoint: target.endpoint,
    });
    const thrown = await failing(error).catch((e: unknown) => e);
    expect(JSON.stringify(thrown) + String(thrown)).not.toContain("secret");
    expect((thrown as Error).cause).toBeUndefined();
  });

  it("works with the real library up to the network (keys are accepted, message encrypted)", async () => {
    const ecdh = createECDH("prime256v1");
    const real = {
      endpoint: "https://127.0.0.1:1/x",
      p256dh: ecdh.generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    };
    // Nothing listens there: an unusable key or option would be the library's own error instead.
    await expect(
      createWebPushGateway(keys, { timeoutMs: 500 }).send(real, "{}", options),
    ).rejects.toMatchObject({ status: null });
    const details = generateRequestDetails({ endpoint: real.endpoint, keys: real }, "{}", {
      vapidDetails: keys,
      TTL: 60,
      urgency: "high",
      timeout: 500,
    });
    expect(details.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(details.headers.Authorization).toMatch(/^vapid t=/);
  });
});

describe("createFakePush", () => {
  it("records pushes and gives the set answers", async () => {
    const fake = createFakePush();
    const send = () => fake.send(target, '{"web_push":8030,"notification":{}}', options);
    expect(await send()).toEqual({ outcome: "sent" });
    fake.answers.set(target.endpoint, "gone");
    expect(await send()).toEqual({ outcome: "gone" });
    fake.answers.set(target.endpoint, "refused");
    expect(await send()).toEqual({ outcome: "refused", status: 413 });
    fake.answers.set(target.endpoint, "busy");
    await expect(send()).rejects.toThrow("503");
    expect(fake.sent).toHaveLength(1);
  });
});
