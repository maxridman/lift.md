import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { MailAccountsScreen } from "./accounts-screen";
import { MailInboxScreen } from "./inbox-screen";
import { SharedInboxesScreen } from "./shared-inboxes-screen";
import { MailThreadScreen } from "./thread-screen";
import {
  folderOf,
  type MailboxItem,
  type MailSetup,
  type SharedInboxItem,
  type ThreadDetail,
  type ThreadItem,
  type ThreadQueue,
} from "./types";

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
  provider: "gmail",
  address: "ion@lift.md",
  displayName: null,
  status: "active",
  errorCode: null,
  lastSyncAt: null,
  version: 1,
  ...over,
});

const CLIENT = "0194f1c2-0000-7000-8000-0000000000d1";
const OUTGOING = { outgoing: [], retry: vi.fn(), discard: vi.fn() };
const THREAD = {
  ...OUTGOING,
  attachments: { request: vi.fn(), statuses: vi.fn(), save: vi.fn() },
  saveTargets: [],
  sender: null,
  canAttach: false,
  send: vi.fn(),
  queueActions: { assign: vi.fn(), close: vi.fn() },
  clientActions: null,
};

const GMAIL: MailSetup = { mode: "live", providers: ["gmail"] };
const ZOHO: MailSetup = { mode: "live", providers: ["zoho"] };
const BOTH: MailSetup = { mode: "live", providers: ["gmail", "zoho"] };

const ok = () =>
  vi.fn().mockResolvedValue({ ok: true, data: { url: "https://accounts.google.com/x" } });

describe("MailAccountsScreen", () => {
  beforeEach(cleanup);

  it("tells the user when mail is off and disables connect", () => {
    renderWithIntl(
      <ToastProvider>
        <MailAccountsScreen
          setup={{ mode: "off", providers: [] }}
          mailboxes={[]}
          signatures={{}}
          canConnect
          result={null}
          connect={ok()}
          connectZoho={ok()}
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
          setup={GMAIL}
          mailboxes={[]}
          signatures={{}}
          canConnect
          result={null}
          connect={connect}
          connectZoho={ok()}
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
          setup={GMAIL}
          mailboxes={[
            box({ status: "error", errorCode: "address_mismatch" }),
            box({ id: "b2", kind: "shared", address: "office@lift.md" }),
          ]}
          signatures={{}}
          canConnect
          result="connecting"
          connect={ok()}
          connectZoho={ok()}
          pause={ok()}
          disconnect={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("ion@lift.md").length).toBeGreaterThan(0);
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
          setup={GMAIL}
          inboxes={[inbox]}
          staff={[{ id: "u1", name: "Ana Rusu" }]}
          connect={ok()}
          connectZoho={ok()}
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
          setup={GMAIL}
          inboxes={[]}
          staff={[]}
          connect={ok()}
          connectZoho={ok()}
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

describe("connecting Zoho", () => {
  beforeEach(cleanup);

  const accounts = (
    setup: MailSetup,
    mailboxes: MailboxItem[],
    connectZoho = vi.fn().mockResolvedValue({ ok: true, data: null }),
  ) => {
    renderWithIntl(
      <ToastProvider>
        <MailAccountsScreen
          setup={setup}
          mailboxes={mailboxes}
          signatures={{}}
          canConnect
          result={null}
          connect={ok()}
          connectZoho={connectZoho}
          pause={ok()}
          disconnect={ok()}
        />
      </ToastProvider>,
    );
    return connectZoho;
  };
  const inboxes = (setup: MailSetup, items: SharedInboxItem[]) => {
    const connectZoho = vi.fn().mockResolvedValue({ ok: true, data: null });
    renderWithIntl(
      <ToastProvider>
        <SharedInboxesScreen
          setup={setup}
          inboxes={items}
          staff={[]}
          connect={ok()}
          connectZoho={connectZoho}
          pause={ok()}
          disconnect={ok()}
          addMember={ok()}
          removeMember={ok()}
        />
      </ToastProvider>,
    );
    return connectZoho;
  };

  it("offers only the providers this environment has", () => {
    accounts(ZOHO, []);
    expect(screen.queryByRole("button", { name: "Connect My Gmail" })).toBeNull();
    expect(screen.getByRole("button", { name: "Connect My Zoho" })).toBeTruthy();
    cleanup();
    accounts(BOTH, []);
    expect(screen.getByRole("button", { name: "Connect My Gmail" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect My Zoho" })).toBeTruthy();
  });

  it("sends the app password for one's own mailbox", async () => {
    const connectZoho = accounts(ZOHO, []);
    await userEvent.click(screen.getByRole("button", { name: "Connect My Zoho" }));
    const field = await screen.findByLabelText(/^App Password/);
    expect(field.getAttribute("type")).toBe("password");
    await userEvent.type(field, "abcd efgh");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(connectZoho).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "personal", password: "abcd efgh" }),
      ),
    );
  });

  it("explains a Zoho error in Zoho's terms and connects the same mailbox again", async () => {
    accounts(BOTH, [box({ provider: "zoho", status: "error", errorCode: "imap_off" })]);
    expect(screen.getByText(/IMAP access is off/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Connect Again" }));
    expect(await screen.findByLabelText(/^App Password/)).toBeTruthy();
  });

  it("asks for the address of a new shared inbox", async () => {
    const connectZoho = inboxes(BOTH, []);
    await userEvent.click(screen.getByRole("button", { name: "Connect Zoho Inbox" }));
    await userEvent.type(await screen.findByLabelText(/^Mailbox Address/), "service@lift.md");
    await userEvent.type(screen.getByLabelText(/^App Password/), "secret");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(connectZoho).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "shared", address: "service@lift.md", password: "secret" }),
      ),
    );
  });

  it("keeps the address of a known shared inbox", async () => {
    const connectZoho = inboxes(ZOHO, [
      {
        ...box({ kind: "shared", provider: "zoho", address: "info@lift.md", status: "error" }),
        memberIds: [],
      },
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Connect Again" }));
    expect(screen.queryByLabelText(/^Mailbox Address/)).toBeNull();
    await userEvent.type(await screen.findByLabelText(/^App Password/), "secret");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(connectZoho).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "shared", address: "info@lift.md", password: "secret" }),
      ),
    );
  });
});

const thread = (over: Partial<ThreadItem> = {}): ThreadItem => ({
  id: "0194f1c2-0000-7000-8000-0000000000b1",
  subject: "Lift oprit",
  lastMessageAt: "2026-12-01T08:00:00.000Z",
  status: null,
  assignee: null,
  unread: 1,
  messages: 2,
  snippet: "Bună ziua",
  fromName: "Ion Rusu",
  fromAddress: "ion@client.md",
  clients: [{ id: "c1", name: "Dacia 23" }],
  domainOnly: false,
  hasAttachments: true,
  ...over,
});

describe("MailInboxScreen", () => {
  beforeEach(cleanup);

  it("links back to the newest page when paged", () => {
    renderWithIntl(
      <ToastProvider>
        <MailInboxScreen
          {...OUTGOING}
          mailboxes={[
            {
              id: "m1",
              kind: "personal",
              address: "ana@lift.md",
              displayName: null,
              status: "active",
              unread: 0,
              open: 0,
              canWork: true,
            },
          ]}
          mailboxId="m1"
          folder="sent"
          q=""
          paged
          threads={[thread({ unread: 0 })]}
          nextCursor={null}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("link", { name: "Newer" }).getAttribute("href")).not.toContain(
      "cursor",
    );
    expect(screen.getByRole("link", { name: "Sent" }).getAttribute("aria-current")).toBe("page");
  });

  it("opens folders and mailboxes in a left panel from the menu button (phones)", async () => {
    renderWithIntl(
      <ToastProvider>
        <MailInboxScreen
          {...OUTGOING}
          mailboxes={[
            {
              id: "m1",
              kind: "personal",
              address: "ana@lift.md",
              displayName: null,
              status: "active",
              unread: 0,
              open: 0,
              canWork: true,
            },
          ]}
          mailboxId="m1"
          folder="inbox"
          q=""
          threads={[]}
          nextCursor={null}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Folders and mailboxes" }));
    const panel = await screen.findByRole("dialog", { name: "Mail" });
    expect(panel.getAttribute("data-side")).toBe("left");
    expect(within(panel).getByRole("link", { name: "Trash" })).toBeTruthy();
  });

  it("offers to connect when the user has no mailbox", () => {
    renderWithIntl(
      <ToastProvider>
        <MailInboxScreen
          {...OUTGOING}
          mailboxes={[]}
          mailboxId={null}
          folder="inbox"
          q=""
          threads={[]}
          nextCursor={null}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("No mailbox connected yet")).toBeTruthy();
  });

  it("lists threads with unread marks, client badges and a domain highlight", () => {
    renderWithIntl(
      <ToastProvider>
        <MailInboxScreen
          {...OUTGOING}
          mailboxes={[
            {
              id: "m1",
              kind: "personal",
              address: "ana@lift.md",
              displayName: null,
              status: "active",
              unread: 3,
              open: 0,
              canWork: true,
            },
            {
              id: "m2",
              kind: "shared",
              address: "office@lift.md",
              displayName: "Office",
              status: "active",
              unread: 0,
              open: 0,
              canWork: true,
            },
          ]}
          mailboxId="m1"
          folder="inbox"
          q=""
          threads={[thread(), thread({ id: "t2", subject: "Other", unread: 0, domainOnly: true })]}
          nextCursor="1764576000000_0194f1c2-0000-7000-8000-0000000000b1"
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("ana@lift.md").length).toBeGreaterThan(0);
    // One dropdown chooses the mailbox (Max, 2026-12-13).
    expect(screen.getByRole("combobox", { name: "Mailboxes" }).textContent).toContain(
      "ana@lift.md (3)",
    );
    expect(screen.getByText("3 unread conversations")).toBeTruthy();
    expect(screen.getByText("Lift oprit")).toBeTruthy();
    expect(screen.getByText("Dacia 23")).toBeTruthy();
    expect(screen.getByText("Dacia 23 (same domain)")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Older" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Newer" })).toBeNull();
    // Gmail layout: folders are links in the left rail, the open one marked.
    const inbox = screen.getByRole("link", { name: /^Inbox/ });
    expect(inbox.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Sent" }).getAttribute("href")).toContain(
      "folder=sent",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Mail" })).toBeTruthy();
    // Gmail: settings (Mail Accounts) is the gear at the top right, beside search.
    expect(screen.getByRole("link", { name: "Mail Accounts" }).getAttribute("href")).toContain(
      "/mail/accounts",
    );
    expect(screen.getAllByRole("link", { name: /Lift oprit/ })[0]!.getAttribute("href")).toContain(
      "/mail/threads/",
    );
  });

  it("shows a shared inbox as a queue: Open, Assigned, Done and who has each", () => {
    renderWithIntl(
      <ToastProvider>
        <MailInboxScreen
          {...OUTGOING}
          mailboxes={[
            {
              id: "m2",
              kind: "shared",
              address: "office@lift.md",
              displayName: "Office",
              status: "active",
              unread: 9,
              open: 2,
              canWork: true,
            },
          ]}
          mailboxId="m2"
          folder="assigned"
          q=""
          threads={[thread({ status: "assigned", assignee: "Ana Rusu" })]}
          nextCursor={null}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("2 open conversations")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Assigned" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.queryByRole("link", { name: "Archive" })).toBeNull();
    expect(screen.getByText("Ana Rusu")).toBeTruthy();
  });

  it("opens the mailbox's first folder when asked for one it does not have", () => {
    expect(folderOf("shared", "inbox")).toBe("open");
    expect(folderOf("personal", "done")).toBe("inbox");
    expect(folderOf("shared", "sent")).toBe("sent");
    expect(folderOf("personal", undefined)).toBe("inbox");
  });
});

describe("MailThreadScreen", () => {
  beforeEach(cleanup);

  const detail = (over: Partial<ThreadDetail> = {}): ThreadDetail => ({
    id: "0194f1c2-0000-7000-8000-0000000000c1",
    subject: "Lift oprit",
    mailbox: {
      id: "m1",
      kind: "personal",
      label: "ana@lift.md",
      address: "ana@lift.md",
      active: true,
    },
    clients: [{ id: "c1", name: "Dacia 23", match: "domain" }],
    canWork: true,
    queue: null,
    links: [],
    messages: [
      {
        id: "x1",
        direction: "in",
        sentAt: "2026-12-01T08:00:00.000Z",
        fromName: "Ion",
        bodyText: "",
        bodyHtml: '<p>Hi</p><img data-remote-src="https://t.example/p.gif" />',
        unread: true,
        trashed: false,
        inInbox: true,
        participants: [{ role: "from", address: "ion@client.md", name: "Ion" }],
        attachments: [
          {
            id: "a1",
            filename: "act.pdf",
            mimeType: "application/pdf",
            sizeBytes: 2048,
            inline: false,
            contentId: null,
            state: "remote",
          },
          {
            id: "a2",
            filename: "run.exe",
            mimeType: "application/x-msdownload",
            sizeBytes: 10,
            inline: false,
            contentId: null,
            state: "blocked",
          },
        ],
      },
    ],
    ...over,
  });

  it("marks an unread thread read on opening, and shows images only on request", async () => {
    const change = ok();
    renderWithIntl(
      <ToastProvider>
        <MailThreadScreen {...THREAD} thread={detail()} change={change} showClientLinks />
      </ToastProvider>,
    );
    await vi.waitFor(() =>
      expect(change).toHaveBeenCalledWith({ threadId: detail().id, action: "read" }),
    );
    expect(screen.getByText("Dacia 23 (same domain, check)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open act.pdf" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open run.exe" })).toBeNull();
    expect(screen.getByText("Blocked: program file")).toBeTruthy();
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("srcdoc")).not.toContain(' src="https://t.example');
    await userEvent.click(screen.getByRole("button", { name: "Show Images" }));
    expect(document.querySelector("iframe")!.getAttribute("srcdoc")).toContain(
      ' src="https://t.example/p.gif"',
    );
    await userEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(change).toHaveBeenLastCalledWith({ threadId: detail().id, action: "archive" });
  });

  it("offers no changes to a member without mail.inbox.work", () => {
    const change = ok();
    renderWithIntl(
      <ToastProvider>
        <MailThreadScreen
          {...THREAD}
          thread={detail({ canWork: false })}
          change={change}
          showClientLinks={false}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move to Trash" })).toBeNull();
    expect(change).not.toHaveBeenCalled();
  });

  const queue = (over: Partial<ThreadQueue> = {}): ThreadQueue => ({
    status: "assigned",
    version: 4,
    assignee: { value: "u1", label: "Ana Rusu" },
    members: [
      { value: "u1", label: "Ana Rusu" },
      { value: "u2", label: "Ion Ceban" },
    ],
    ...over,
  });
  const queued = (over: Partial<ThreadDetail>, props: Partial<typeof THREAD> = {}) => {
    const queueActions = { assign: ok(), close: ok() };
    renderWithIntl(
      <ToastProvider>
        <MailThreadScreen
          {...THREAD}
          {...props}
          queueActions={queueActions}
          thread={detail({ queue: queue(), ...over })}
          change={ok()}
          showClientLinks
        />
      </ToastProvider>,
    );
    return queueActions;
  };

  it("closes and gives away a shared inbox's conversation instead of archiving it", async () => {
    const { assign, close } = queued({});
    const at = { threadId: detail().id, version: 4 };
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(screen.getByText("Assigned")).toBeTruthy();
    await userEvent.click(screen.getByRole("combobox", { name: "Assignee" }));
    await userEvent.click(await screen.findByRole("option", { name: "Ion Ceban" }));
    expect(assign).toHaveBeenCalledWith({ ...at, assigneeId: "u2" });
    await userEvent.click(screen.getByRole("combobox", { name: "Assignee" }));
    await userEvent.click(await screen.findByRole("option", { name: "Unassigned" }));
    expect(assign).toHaveBeenLastCalledWith({ ...at, assigneeId: null });
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledWith({ ...at, closed: true });
  });

  it("offers only Reopen on a closed conversation, and nothing to a reader", async () => {
    const { close } = queued({ queue: queue({ status: "done" }) });
    expect(screen.queryByRole("combobox", { name: "Assignee" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(close).toHaveBeenCalledWith({ threadId: detail().id, version: 4, closed: false });
    cleanup();
    queued({ canWork: false });
    expect(screen.getByText("Ana Rusu")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("links a client by hand and removes only a guessed or manual one", async () => {
    const clientActions = {
      link: ok(),
      unlink: ok(),
      search: vi.fn().mockResolvedValue({ ok: true, data: [{ id: CLIENT, name: "Sigma SRL" }] }),
    };
    queued(
      {
        clients: [
          { id: "c1", name: "Dacia 23", match: "exact" },
          { id: "c2", name: "Orion", match: "manual" },
        ],
      },
      { clientActions } as never,
    );
    expect(screen.queryByRole("button", { name: "Unlink Dacia 23" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Unlink Orion" }));
    expect(clientActions.unlink).toHaveBeenCalledWith({ threadId: detail().id, clientId: "c2" });

    await userEvent.click(screen.getByRole("button", { name: "Link Client" }));
    const drawer = await screen.findByRole("dialog", { name: "Link Client" });
    await userEvent.type(within(drawer).getByRole("combobox"), "sig");
    await userEvent.click(await screen.findByRole("option", { name: /Sigma SRL/ }));
    await userEvent.click(within(drawer).getByRole("button", { name: "Save" }));
    await vi.waitFor(() =>
      expect(clientActions.link).toHaveBeenCalledWith({ threadId: detail().id, clientId: CLIENT }),
    );
  });

  it("lists what was made from it, linked only where the reader may open it", () => {
    queued({
      links: [
        { type: "project_task", id: "k1", label: "Check doors", href: "/projects/p1?task=k1" },
        { type: "purchase_request", id: "k2", label: null, href: null },
      ],
    });
    const list = screen.getByRole("list", { name: "Created From This Email" });
    expect(within(list).getByRole("link", { name: "Check doors" }).getAttribute("href")).toContain(
      "/projects/p1?task=k1",
    );
    expect(within(list).getByText("Purchase Request")).toBeTruthy();
    expect(within(list).getAllByRole("link")).toHaveLength(1);
  });
});
