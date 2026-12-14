import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../../tests/utils/render";
import { CodeForm } from "./code-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/login",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

/** Each send-otp call answers with the next of these bodies. */
function server(...bodies: object[]) {
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify(bodies.shift() ?? { status: true }), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("CodeForm (email first, SMS as backup; Max 2026-12-14)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("names the work email and has no SMS wording when SMS is not allowed", async () => {
    server({ status: true, channel: "email", to: "m***@lift.md", smsBackup: false });
    renderWithIntl(<CodeForm onDone={vi.fn()} onRestart={vi.fn()} />);
    expect(
      await screen.findByText(/sent a 6-digit code to your work email m\*\*\*@lift\.md/),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Code from the email/)).toBeTruthy();
    expect(screen.queryByText(/SMS/)).toBeNull();
  });

  it("offers 'No email code? Send it by SMS' when allowed, then switches the wording", async () => {
    const fetchMock = server(
      { status: true, channel: "email", to: "m***@lift.md", smsBackup: true },
      { status: true, channel: "sms", to: "••• 23", smsBackup: true },
    );
    renderWithIntl(<CodeForm onDone={vi.fn()} onRestart={vi.fn()} />);
    const bySms = await screen.findByRole("button", { name: "No email code? Send it by SMS" });
    await userEvent.click(bySms);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/auth/two-factor/send-otp?via=sms",
      expect.anything(),
    );
    expect(await screen.findByText(/by SMS to your phone ••• 23/)).toBeTruthy();
    expect(screen.getByLabelText(/^Code from the SMS/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send it by SMS/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Send a new code by email" })).toBeTruthy();
  });
});
