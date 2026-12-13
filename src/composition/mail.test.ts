import { describe, expect, it } from "vitest";

import { createFakeGmail } from "@/integrations/gmail/fake";
import { createGmailGateway } from "@/integrations/gmail/gmail";
import { GmailError } from "@/integrations/gmail/types";
import { gatewayErrorCode, type MailboxGateway } from "@/modules/mail";

/**
 * The Gmail adapter and its fake serve the mail module's port structurally
 * (ADR-065): these assignments fail to compile if the shapes drift, and the
 * module reads the adapter's error codes without importing it.
 */
describe("mail wiring", () => {
  it("lets the real adapter and the fake stand in for MailboxGateway", () => {
    const real = createGmailGateway({ clientId: "c", clientSecret: "s" }) satisfies MailboxGateway;
    const fake = createFakeGmail() satisfies MailboxGateway;
    expect(typeof real.authUrl).toBe("function");
    expect(typeof fake.exchangeCode).toBe("function");
  });

  it("reads the stable code of the adapter's errors, and nothing else", () => {
    expect(gatewayErrorCode(new GmailError("cursor_expired", "x"))).toBe("cursor_expired");
    expect(gatewayErrorCode(new Error("cursor_expired"))).toBeNull();
    expect(gatewayErrorCode("invalid_grant")).toBeNull();
  });
});
