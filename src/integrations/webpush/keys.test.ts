import { generateVAPIDKeys } from "web-push";
import { describe, expect, it } from "vitest";
import { vapidPublicKeyOf } from "./keys";

describe("vapidPublicKeyOf", () => {
  it("names the public key of a private key, as the library pairs them", () => {
    const pair = generateVAPIDKeys();
    expect(vapidPublicKeyOf(pair.privateKey)).toBe(pair.publicKey);
  });
});
