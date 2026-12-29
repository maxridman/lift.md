import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { MailComposeScreen } from "./compose-screen";
import { OutgoingList } from "./outgoing-list";
import { SignaturesScreen } from "./signatures-screen";
import { MailThreadScreen } from "./thread-screen";
import type { ComposeSender, MessageItem, ThreadDetail } from "./types";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/mail",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () => ({
  ...(await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
  useRouter: () => ({ refresh: vi.fn(), push, replace: vi.fn() }),
}));

const render = (ui: React.ReactElement) => renderWithIntl(<ToastProvider>{ui}</ToastProvider>);
const done = (data: unknown = null) => vi.fn().mockResolvedValue({ ok: true, data });
const refused = (code: string) =>
  vi.fn().mockResolvedValue({
    ok: false,
    problem: { type: "about:blank", title: code, status: 409, code, requestId: "r1" },
  });

const SENDER: ComposeSender = {
  mailboxId: "m1",
  address: "ana@lift.md",
  label: "ana@lift.md",
  signatureHtml: "<p>Ana, lift.md</p>",
};
const message = (over: Partial<MessageItem> = {}): MessageItem => ({
  id: "x1",
  direction: "in",
  sentAt: "2026-12-01T08:00:00.000Z",
  fromName: "Ion",
  bodyText: "Hi",
  bodyHtml: null,
  unread: false,
  trashed: false,
  inInbox: true,
  participants: [
    { role: "from", address: "ion@client.md", name: "Ion" },
    { role: "to", address: "ana@lift.md", name: null },
    { role: "cc", address: "boss@client.md", name: null },
  ],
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
  ],
  ...over,
});
const thread = (over: Partial<ThreadDetail> = {}): ThreadDetail => ({
  id: "t1",
  subject: "Lift oprit",
  mailbox: {
    id: "m1",
    kind: "personal",
    label: "ana@lift.md",
    address: "ana@lift.md",
    active: true,
  },
  clients: [],
  canWork: true,
  queue: null,
  links: [],
  messages: [message()],
  ...over,
});

function threadScreen(over: Partial<React.ComponentProps<typeof MailThreadScreen>> = {}) {
  const props = {
    thread: thread(),
    change: done(),
    attachments: { request: done({}), statuses: done({}), save: done() },
    saveTargets: [],
    sender: SENDER,
    canAttach: false,
    send: done({ id: "o1" }),
    outgoing: [],
    retry: done(),
    discard: done(),
    showClientLinks: false,
    queueActions: { assign: done(), close: done() },
    clientActions: null,
    ...over,
  };
  render(<MailThreadScreen {...props} />);
  return props;
}

beforeEach(() => {
  cleanup();
  push.mockReset();
});

describe("answering a message", () => {
  it("replies to the sender with the signature shown, and closes once queued", async () => {
    const { send } = threadScreen();
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    const form = screen.getByRole("form", { name: "Reply" });
    expect(within(form).getByLabelText(/^To/)).toHaveProperty("value", "ion@client.md");
    expect(within(form).getByLabelText("Subject")).toHaveProperty("value", "Re: Lift oprit");
    expect(within(form).getByTitle("Signature").getAttribute("srcdoc")).toContain("Ana, lift.md");
    await userEvent.type(within(form).getByLabelText("Text"), "Venim azi");
    await userEvent.click(within(form).getByRole("button", { name: "Send" }));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        mailboxId: "m1",
        kind: "reply",
        sourceMessageId: "x1",
        to: ["ion@client.md"],
        cc: [],
        subject: "Re: Lift oprit",
        body: "Venim azi",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
  });

  it("fills everyone on Reply All, and offers it only when there is someone else", async () => {
    threadScreen();
    await userEvent.click(screen.getByRole("button", { name: "Reply All" }));
    expect(screen.getByLabelText("Cc")).toHaveProperty("value", "boss@client.md");
    cleanup();
    threadScreen({
      thread: thread({ messages: [message({ participants: message().participants.slice(0, 2) })] }),
    });
    expect(screen.queryByRole("button", { name: "Reply All" })).toBeNull();
  });

  it("forwards with the attachments chosen, and asks for a recipient", async () => {
    const { send } = threadScreen();
    await userEvent.click(screen.getByRole("button", { name: "Forward" }));
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByText("Enter at least one address.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/^To/), "not-an-address");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByText("Check the address: not-an-address")).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText(/^To/));
    await userEvent.type(screen.getByLabelText(/^To/), "Boss <boss@lift.md>; x@y.md");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "forward",
        to: ["boss@lift.md", "x@y.md"],
        subject: "Fwd: Lift oprit",
        forwardAttachmentIds: ["a1"],
      }),
    );
  });

  it("answers or forwards an earlier message from its own buttons", async () => {
    const own = message({
      id: "x2",
      direction: "out",
      participants: [
        { role: "from", address: "ana@lift.md", name: "Ana" },
        { role: "to", address: "ion@client.md", name: "Ion" },
      ],
      attachments: [],
    });
    threadScreen({ thread: thread({ messages: [message(), own] }) });
    const first = screen.getByRole("article", { name: "Ion" });
    await userEvent.click(within(first).getByRole("button", { name: "Forward" }));
    const form = screen.getByRole("form", { name: "Forward" });
    expect(within(form).getByRole("checkbox", { name: /act\.pdf/ })).toBeTruthy();
    expect(within(first).queryByRole("button", { name: "Forward" })).toBeNull();
  });

  it("keeps the text and the same id when sending is refused", async () => {
    const send = refused("mail_too_large");
    threadScreen({ send });
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.type(screen.getByLabelText("Text"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findAllByText(/over 18 MB/)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Text")).toHaveProperty("value", "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(send.mock.calls[0]![0].id).toBe(send.mock.calls[1]![0].id);
  });

  it("asks before throwing a written text away", async () => {
    threadScreen();
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    await userEvent.type(screen.getByLabelText("Text"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reply" })),
    );
  });

  it("offers no writing to readers, or while the mailbox is paused", () => {
    threadScreen({ sender: null, thread: thread({ canWork: false }) });
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    cleanup();
    threadScreen({ thread: thread({ mailbox: { ...thread().mailbox, active: false } }) });
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    expect(screen.getByText(/paused or disconnected/)).toBeTruthy();
  });
});

describe("attachments", () => {
  it("fetches a file on the first click and opens it when it is ready", async () => {
    const request = done({ a1: "pending" });
    // Until the worker has fetched it, the file still counts as being in Gmail.
    const statuses = done({ a1: "ready" }).mockResolvedValueOnce({
      ok: true,
      data: { a1: "remote" },
    });
    threadScreen({ attachments: { request, statuses, save: done() } });
    await userEvent.click(screen.getByRole("button", { name: "Open act.pdf" }));
    expect(request).toHaveBeenCalledWith({ attachmentIds: ["a1"] });
    const dialog = await screen.findByRole("dialog", { name: "act.pdf" }, { timeout: 4000 });
    expect(within(dialog).getByText("Download").getAttribute("href")).toBe(
      "/api/v1/mail/attachments/a1",
    );
  });

  it("marks a file that turned out to be a program", async () => {
    threadScreen({
      attachments: { request: done({ a1: "blocked" }), statuses: done(), save: done() },
    });
    await userEvent.click(screen.getByRole("button", { name: "Open act.pdf" }));
    expect(await screen.findByText("Blocked: program file")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open act.pdf" })).toBeNull();
  });

  it("saves a file to My Files", async () => {
    const save = done();
    threadScreen({
      saveTargets: [
        { folderId: null, name: "My Files" },
        { folderId: "f1", name: "Contracts" },
      ],
      attachments: { request: done({ a1: "ready" }), statuses: done(), save },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save act.pdf to Files" }));
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ attachmentId: "a1", folderId: null }));
    expect(await screen.findByText("Saved to My Files")).toBeTruthy();
  });

  it("puts the message's own pictures into the text", async () => {
    const png = new Blob([new Uint8Array([1])], { type: "image/png" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => png }));
    threadScreen({
      attachments: { request: done({ p1: "ready" }), statuses: done(), save: done() },
      thread: thread({
        messages: [
          message({
            bodyHtml: '<p>Hi</p><img data-cid="logo1" />',
            attachments: [
              {
                id: "p1",
                filename: "logo.png",
                mimeType: "image/png",
                sizeBytes: 10,
                inline: true,
                contentId: "logo1",
                state: "remote",
              },
            ],
          }),
        ],
      }),
    });
    // Shown in the text, so not listed as a file.
    expect(screen.queryByRole("button", { name: "Open logo.png" })).toBeNull();
    await waitFor(() =>
      expect(document.querySelector("iframe")!.getAttribute("srcdoc")).toContain(
        'src="data:image/png;base64,',
      ),
    );
    vi.unstubAllGlobals();
  });
});

describe("OutgoingList", () => {
  it("shows why a message was not sent, and sends it again or discards it", async () => {
    const retry = done();
    const discard = done();
    const item = {
      id: "o1",
      to: ["ion@client.md"],
      subject: "Act",
      snippet: "Hi",
      files: 0,
      status: "failed" as const,
      errorCode: "refused",
      refused: [],
      requestedAt: "2026-12-01T08:00:00.000Z",
    };
    render(<OutgoingList items={[item]} canWork retry={retry} discard={discard} />);
    expect(screen.getByText(/mail server refused the message/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Send Again" }));
    expect(retry).toHaveBeenCalledWith({ outgoingId: "o1" });
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(discard).toHaveBeenCalledWith({ outgoingId: "o1" }));
  });
});

describe("OutgoingList, partly refused", () => {
  it("names the recipients the server refused, with nothing to send again", () => {
    const item = {
      id: "o1",
      to: ["ion@client.md", "gone@client.md"],
      subject: "Act",
      snippet: "Hi",
      files: 0,
      status: "sent" as const,
      errorCode: null,
      refused: ["gone@client.md"],
      requestedAt: "2026-12-01T08:00:00.000Z",
    };
    render(<OutgoingList items={[item]} canWork retry={done()} discard={done()} />);
    expect(screen.getByText(/refused: gone@client.md/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send Again" })).toBeNull();
  });
});

describe("MailComposeScreen", () => {
  it("writes from the chosen address and returns to its mailbox", async () => {
    const send = done({ id: "o1" });
    render(<MailComposeScreen senders={[SENDER]} mailboxId="m1" canAttach={false} send={send} />);
    await userEvent.type(screen.getByLabelText(/^To/), "ion@client.md");
    await userEvent.type(screen.getByLabelText("Text"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/mail?mailbox=m1"));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "new", sourceMessageId: null, to: ["ion@client.md"] }),
    );
  });

  it("explains when there is no mailbox to write from", () => {
    render(<MailComposeScreen senders={[]} mailboxId={null} canAttach send={done()} />);
    expect(screen.getByText(/no connected mailbox/)).toBeTruthy();
  });
});

describe("SignaturesScreen", () => {
  it("previews and saves an address's own signature", async () => {
    const save = done();
    const preview = done({ html: "<b>Office</b>" });
    render(
      <SignaturesScreen
        items={[
          {
            address: null,
            name: "Max",
            email: "max@lift.md",
            phone: null,
            kind: "company",
            own: "{name}",
            html: "Max",
          },
          {
            address: "office@lift.md",
            name: "Office",
            email: "office@lift.md",
            phone: null,
            kind: "shared",
            own: null,
            html: "Office",
          },
        ]}
        save={save}
        preview={preview}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Signature: office@lift.md" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Text or HTML"), "Office");
    await userEvent.click(within(dialog).getByRole("button", { name: "Preview" }));
    expect((await within(dialog).findByTitle("Preview")).getAttribute("srcdoc")).toContain(
      "<b>Office</b>",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ address: "office@lift.md", body: "Office" });
  });
});
