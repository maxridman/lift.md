import { describe, expect, it } from "vitest";

import { createFakeGmail } from "@/integrations/gmail/fake";
import { createGmailGateway } from "@/integrations/gmail/gmail";
import { GmailError } from "@/integrations/gmail/types";
import { createFakeZoho } from "@/integrations/zoho/fake";
import { MailProviderError } from "@/integrations/zoho/types";
import { createZohoGateway } from "@/integrations/zoho/zoho";
import { gatewayErrorCode, type ImapGateway, type MailboxGateway } from "@/modules/mail";

import { mailSetupOf } from "./index";

/**
 * The mail adapters and their fakes serve the mail module's ports structurally
 * (ADR-065, ADR-112): these assignments fail to compile if the shapes drift, and the
 * module reads the adapter's error codes without importing it.
 */
describe("mail wiring", () => {
  it("lets the real adapter and the fake stand in for MailboxGateway", () => {
    const real = createGmailGateway({ clientId: "c", clientSecret: "s" }) satisfies MailboxGateway;
    const fake = createFakeGmail() satisfies MailboxGateway;
    expect(typeof real.authUrl).toBe("function");
    expect(typeof fake.exchangeCode).toBe("function");
  });

  it("lets Zoho and its fake stand in for ImapGateway", () => {
    const real = createZohoGateway() satisfies ImapGateway;
    const fake = createFakeZoho() satisfies ImapGateway;
    expect(typeof real).toBe(typeof fake);
  });

  it.each([
    ["off", "off", []],
    ["gmail", "live", ["gmail"]],
    ["zoho", "live", ["zoho"]],
    ["gmail,zoho", "live", ["gmail", "zoho"]],
    ["fake", "fake", ["gmail", "zoho"]],
  ] as const)("offers the right providers for MAIL_GATEWAY=%s", (value, mode, providers) => {
    expect(mailSetupOf({ MAIL_GATEWAY: value })).toEqual({ mode, providers });
  });

  it("reads the stable code of the adapter's errors, and nothing else", () => {
    expect(gatewayErrorCode(new GmailError("cursor_expired", "x"))).toBe("cursor_expired");
    expect(gatewayErrorCode(new MailProviderError("imap_off", "x"))).toBe("imap_off");
    expect(gatewayErrorCode(new Error("cursor_expired"))).toBeNull();
    expect(gatewayErrorCode("invalid_grant")).toBeNull();
  });
});
