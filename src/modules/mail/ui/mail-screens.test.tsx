import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { MailAccountsScreen } from "./accounts-screen";
import { SharedInboxesScreen } from "./shared-inboxes-screen";
import type { MailboxItem, SharedInboxItem } from "./types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/mail/accounts",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const box = (over: Partial<MailboxItem> = {}): MailboxItem => ({
  id: "0194f1c2-0000-7000-8000-0000000000a1",
  kind: "personal",
  address: "ion@lift.md",
  displayName: null,
  status: "active",
  errorCode: null,
  lastSyncAt: null,
  version: 1,
  ...over,
});

const ok = () =>
  vi.fn().mockResolvedValue({ ok: true, data: { url: "https://accounts.google.com/x" } });

describe("MailAccountsScreen", () => {
  beforeEach(cleanup);

  it("tells the user when mail is off and disables connect", () => {
    renderWithIntl(
      <ToastProvider>
        <MailAccountsScreen
          mode="off"
          mailboxes={[]}
          canConnect
          result={null}
          connect={ok()}
          pause={ok()}
          disconnect={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Mail is not set up yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect My Gmail" }).hasAttribute("disabled")).toBe(
      true,
    );
  });

  it("offers connect when no personal mailbox exists", async () => {
    const connect = ok();
    renderWithIntl(
      <ToastProvider>
        <MailAccountsScreen
          mode="fake"
          mailboxes={[]}
          canConnect
          result={null}
          connect={connect}
          pause={ok()}
          disconnect={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Your mailbox is not connected")).toBeTruthy();
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    await userEvent.click(screen.getByRole("button", { name: "Connect My Gmail" }));
    expect(connect).toHaveBeenCalledWith({ kind: "personal" });
    vi.unstubAllGlobals();
  });

  it("shows the mailbox, its error and the shared inboxes", () => {
    renderWithIntl(
      <ToastProvider>
        <MailAccountsScreen
          mode="gmail"
          mailboxes={[
            box({ status: "error", errorCode: "address_mismatch" }),
            box({ id: "b2", kind: "shared", address: "office@lift.md" }),
          ]}
          canConnect
          result="connecting"
          connect={ok()}
          pause={ok()}
          disconnect={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("ion@lift.md")).toBeTruthy();
    expect(screen.getByText(/Google gave access/)).toBeTruthy();
    expect(screen.getAllByText("office@lift.md").length).toBeGreaterThan(0);
    expect(screen.getByText(/different account/)).toBeTruthy();
  });
});

describe("SharedInboxesScreen", () => {
  beforeEach(cleanup);

  it("lists inboxes with members and marks former users", () => {
    const inbox: SharedInboxItem = {
      ...box({ kind: "shared", address: "office@lift.md" }),
      memberIds: ["u1", "gone"],
    };
    renderWithIntl(
      <ToastProvider>
        <SharedInboxesScreen
          mode="gmail"
          inboxes={[inbox]}
          staff={[{ id: "u1", name: "Ana Rusu" }]}
          connect={ok()}
          pause={ok()}
          disconnect={ok()}
          addMember={ok()}
          removeMember={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("office@lift.md").length).toBeGreaterThan(0);
    expect(screen.getByText("Ana Rusu")).toBeTruthy();
    expect(screen.getByText("Former user")).toBeTruthy();
  });

  it("shows the empty state", () => {
    renderWithIntl(
      <ToastProvider>
        <SharedInboxesScreen
          mode="fake"
          inboxes={[]}
          staff={[]}
          connect={ok()}
          pause={ok()}
          disconnect={ok()}
          addMember={ok()}
          removeMember={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("No shared inboxes yet")).toBeTruthy();
  });
});
