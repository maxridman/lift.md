import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { DocumentEmail, DocumentSendRow } from "../service/send";
import { DocumentEmailsCard } from "./document-emails-card";

const search = { current: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/billing/periods/2026-11",
  useSearchParams: () => search.current,
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ID = "0194f1c2-0000-7000-8000-000000000001";

const email = (over: Partial<DocumentEmail> = {}): DocumentEmail => ({
  id: ID,
  template: "billing.documents",
  relatedId: ID,
  invoiceId: ID,
  recipient: "ana@example.test",
  status: "sent",
  attempts: 1,
  requestedBy: null,
  createdAt: "2026-12-13T09:00:00Z",
  sentAt: "2026-12-13T09:01:00Z",
  reference: "SW-2026-00001",
  ...over,
});

const row = (over: Partial<DocumentSendRow> = {}): DocumentSendRow => ({
  invoiceId: ID,
  clientId: ID,
  client: "Asociația Test",
  source: "period",
  reference: "2026-11",
  totalBani: 100n,
  recipients: ["ana@example.test"],
  skip: null,
  ...over,
});

describe("DocumentEmailsCard", () => {
  beforeEach(cleanup);

  it("lists sent mail and sends a month after a confirmation, naming what waits", async () => {
    const send = vi.fn(async () => ({ ok: true as const, data: { queued: 1, skipped: 1 } }));
    renderWithIntl(
      <ToastProvider>
        <DocumentEmailsCard
          emails={[
            email(),
            email({ id: "0194f1c2-0000-7000-8000-000000000002", status: "failed" }),
          ]}
          target={{ month: "2026-11" }}
          preview={[
            row(),
            row({
              invoiceId: "0194f1c2-0000-7000-8000-000000000003",
              client: "Bloc 2",
              skip: "no_address",
              recipients: [],
            }),
          ]}
          send={send}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("ana@example.test").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(0);
    expect(screen.getByText(/Bloc 2 · 2026-11: no email address/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send to Clients" }));
    const dialog = await screen.findByRole("dialog", { name: "Email this month’s documents?" });
    expect(within(dialog).getByText(/1 invoice goes to 1 address/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ month: "2026-11" })),
    );
  });

  it("shows no send button without the permission", () => {
    renderWithIntl(
      <ToastProvider>
        <DocumentEmailsCard emails={[]} target={{ statementId: ID }} />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Send to Client" })).toBeNull();
    expect(screen.getAllByText("No documents emailed yet").length).toBeGreaterThan(0);
  });
});
