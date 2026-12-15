import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { ClientMessageRow, ClientTemplateRow } from "../db/client-messages";
import { ClientMessagesCard, ClientSendButton, NoticePrompt } from "./client-message-parts";
import { ClientTemplatesScreen } from "./client-templates-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/notification-templates",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const T1 = "00000000-0000-4000-8000-000000000001";
const template = (over: Partial<ClientTemplateRow>): ClientTemplateRow => ({
  id: T1,
  name: "Reminder",
  purpose: "debtor_reminder",
  channel: "sms",
  stage: null,
  subjectRo: null,
  subjectRu: null,
  bodyRo: "Datorie {amount}",
  bodyRu: "Долг {amount}",
  archivedAt: null,
  version: 1,
  createdBy: "u",
  createdAt: new Date("2026-12-15T10:00:00Z"),
  updatedBy: "u",
  updatedAt: new Date("2026-12-15T10:00:00Z"),
  ...over,
});
const stages = [{ value: "installation", label: "Installation" }];

describe("ClientTemplatesScreen", () => {
  beforeEach(cleanup);

  it("adds a template; the stage field shows only for stage notices", async () => {
    const create = vi.fn().mockResolvedValue({ ok: true, data: { id: T1 } });
    renderWithIntl(
      <ToastProvider>
        <ClientTemplatesScreen
          templates={[template({}), template({ id: "x", name: "Old", archivedAt: new Date() })]}
          stages={stages}
          canManage
          create={create}
          update={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { name: "Notification Templates" })).toBeInTheDocument();
    expect(screen.getAllByText("Archived").length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Add template" }));
    expect(screen.queryByLabelText(/Project stage/)).toBeNull();
    await userEvent.type(await screen.findByLabelText(/^Name/), "Debt SMS");
    await userEvent.type(screen.getByLabelText(/Text \(Romanian\)/), "Aveți o datorie de ");
    await userEvent.type(screen.getByLabelText(/Text \(Russian\)/), "У вас долг");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Debt SMS", purpose: "debtor_reminder", channel: "sms" }),
      ),
    );
  });

  it("refuses an unknown field and hides editing from senders", async () => {
    const create = vi.fn();
    renderWithIntl(
      <ToastProvider>
        <ClientTemplatesScreen
          templates={[]}
          stages={stages}
          canManage
          create={create}
          update={vi.fn()}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Add template" }));
    await userEvent.type(await screen.findByLabelText(/^Name/), "Bad");
    // userEvent treats "{" as a key descriptor: "{{" types one brace.
    await userEvent.type(screen.getByLabelText(/Text \(Romanian\)/), "Suma {{suma}");
    await userEvent.type(screen.getByLabelText(/Text \(Russian\)/), "Сумма");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Unknown field in braces/)).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
    cleanup();

    renderWithIntl(
      <ToastProvider>
        <ClientTemplatesScreen
          templates={[template({})]}
          stages={stages}
          canManage={false}
          create={vi.fn()}
          update={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Add template" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

describe("client message parts", () => {
  beforeEach(cleanup);
  const templates = [
    {
      id: T1,
      name: "Reminder",
      channel: "email" as const,
      bodyRo: "Plătiți {amount}",
      bodyRu: "Оплатите {amount}",
    },
  ];

  it("Not now puts the notice off; Send now sends with the hidden ids", async () => {
    const postpone = vi.fn().mockResolvedValue({ ok: true, data: { taskId: "t" } });
    const send = vi.fn().mockResolvedValue({ ok: true, data: { id: "m", deliveries: 1 } });
    const M = "00000000-0000-4000-8000-0000000000aa";
    renderWithIntl(
      <ToastProvider>
        <NoticePrompt
          title="Payment due"
          description="Not now puts a task on your list"
          state="ask"
          at={null}
          templates={templates}
          hidden={{ milestoneId: M }}
          send={send}
          postpone={postpone}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(postpone).toHaveBeenCalledWith({ milestoneId: M }));
    await userEvent.click(screen.getByRole("button", { name: "Send now" }));
    expect(await screen.findByText("Plătiți {amount}")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ milestoneId: M, templateId: T1, channel: "email" }),
      ),
    );
  });

  it("without a template the send buttons are off and say where to add one", () => {
    renderWithIntl(
      <ToastProvider>
        <NoticePrompt
          title="Stage"
          description="d"
          state="sent"
          at={new Date("2026-12-15T10:00:00Z")}
          templates={[]}
          hidden={{}}
          send={vi.fn()}
          postpone={vi.fn()}
        />
        <ClientSendButton
          label="Send reminder"
          title="Remind"
          templates={[]}
          hidden={{ clientIds: [] }}
          action={vi.fn()}
          success="ok"
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Send now" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send reminder" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Not now" })).toBeNull();
    expect(screen.getByText(/No template for this message yet/)).toBeInTheDocument();
  });

  it("a bulk reminder warns about skipped clients", async () => {
    const action = vi.fn().mockResolvedValue({
      ok: true,
      data: { sent: 1, skipped: [{ clientId: "c", reason: "x" }] },
    });
    renderWithIntl(
      <ToastProvider>
        <ClientSendButton
          label="Remind overdue clients"
          title="Remind"
          templates={templates}
          hidden={{ clientIds: [T1] }}
          action={action}
          success="Reminders queued"
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Remind overdue clients" }));
    await userEvent.click(await screen.findByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith(expect.objectContaining({ clientIds: [T1] })),
    );
    expect(await screen.findByText(/1 client was skipped/)).toBeInTheDocument();
  });

  it("the log lists sent and put-off messages", () => {
    const row = (over: Partial<ClientMessageRow>): ClientMessageRow => ({
      id: "m1",
      clientId: "c",
      purpose: "debtor_reminder",
      templateId: T1,
      channel: "sms",
      subject: null,
      body: "Datorie 1 500,00",
      recipients: [{ channel: "sms", to: "+37369000000" }],
      status: "sent",
      relatedType: "register.client",
      relatedId: "c",
      relatedKey: null,
      taskId: null,
      createdBy: "u",
      createdAt: new Date("2026-12-15T10:00:00Z"),
      ...over,
    });
    renderWithIntl(
      <ToastProvider>
        <ClientMessagesCard
          messages={[
            row({}),
            row({
              id: "m2",
              purpose: "payment_notice",
              status: "postponed",
              channel: null,
              body: null,
              recipients: [],
            }),
          ]}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Sent to 1 contact").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Put off").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Datorie 1 500,00").length).toBeGreaterThan(0);
  });
});
