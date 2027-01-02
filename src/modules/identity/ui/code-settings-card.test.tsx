import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import { CodeSettingsCard } from "./code-settings-card";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

describe("CodeSettingsCard (SMS for everyone with a phone; Max 2027-01-02)", () => {
  afterEach(cleanup);

  it("names the phone the sign-in page can send a code to, with nothing to turn on", () => {
    renderWithIntl(
      <CodeSettingsCard settings={{ required: true, phone: "+37369555123", smsAvailable: true }} />,
    );
    expect(screen.getByText(/by SMS to \+37369555123/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("sends people without a phone to an administrator", () => {
    renderWithIntl(
      <CodeSettingsCard settings={{ required: true, phone: null, smsAvailable: true }} />,
    );
    expect(screen.getByText(/ask an administrator to add your mobile number/)).toBeTruthy();
  });

  it("says when SMS is not set up yet", () => {
    renderWithIntl(
      <CodeSettingsCard
        settings={{ required: true, phone: "+37369555123", smsAvailable: false }}
      />,
    );
    expect(screen.getByText(/SMS is not set up yet/)).toBeTruthy();
  });
});
