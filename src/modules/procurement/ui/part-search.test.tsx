import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { OfferView, PartSearchView } from "../service/part-search";
import { QuotesCard } from "./quotes-card";

const refresh = vi.fn();
const router = { refresh, push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/en/procurement/requests",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const REQUEST = "0194f1c2-0000-7000-8000-000000000001";
const DOOR = "0194f1c2-0000-7000-8000-0000000000a1";
const ROLLER = "0194f1c2-0000-7000-8000-0000000000a2";

const offer = (over: Partial<OfferView> = {}): OfferView => ({
  position: 0,
  match: "exact",
  url: "https://www.parts.example.com/1",
  site: "parts.example.com",
  title: "GCA26800KX1 board",
  seller: "Foo Lift Co.",
  country: "China",
  priceText: "US$ 45.50",
  price: { amount: "45.50", currency: "USD" },
  minQuantity: "2 pieces",
  condition: "new_original",
  quote: "GCA26800KX1 US$ 45.50, min. 2 pieces",
  ...over,
});
const found = (over: Partial<PartSearchView> = {}): PartSearchView => ({
  id: "0194f1c2-0000-7000-8000-0000000000f1",
  requestId: REQUEST,
  lineId: DOOR,
  partName: "Door board",
  partNumber: "GCA26800KX1",
  make: null,
  model: null,
  note: null,
  state: "done",
  failure: null,
  createdAt: "2026-12-26T09:00:00Z",
  offers: [offer()],
  ...over,
});

describe("part search", () => {
  beforeEach(cleanup);
  afterEach(() => vi.unstubAllGlobals());

  const show = (
    options: { latest?: PartSearchView[]; answer?: PartSearchView; allowed?: boolean } = {},
  ) => {
    const start = vi.fn(async (_values: unknown) => ({
      ok: true as const,
      data: options.answer ?? found({ state: "pending", offers: [] }),
    }));
    const create = vi.fn(async (_values: unknown) => ({ ok: true as const, data: null }));
    renderWithIntl(
      <ToastProvider>
        <QuotesCard
          requestId={REQUEST}
          today="2026-12-26"
          items={[
            { id: DOOR, name: "Door board", quantity: "2.000", unit: "buc" },
            { id: ROLLER, name: "Roller", quantity: "1.000", unit: "buc" },
          ]}
          quotes={[]}
          paidBani={null}
          rates={[]}
          exchangeRates={[{ currency: "USD", rate: "17.000000", day: "2026-12-26" } as never]}
          suppliers={[]}
          search={
            options.allowed === false
              ? null
              : {
                  latest: options.latest ?? [],
                  codes: { [DOOR]: "GCA26800KX1", [ROLLER]: null },
                  make: "Otis",
                  model: null,
                  start,
                }
          }
          can={{ edit: true, recordPaid: false, settings: false }}
          actions={{
            create,
            update: create,
            withdraw: create,
            choose: create,
            paid: create,
            rate: create,
          }}
        />
      </ToastProvider>,
    );
    return { start, create, user: userEvent.setup() };
  };

  it("isn't offered without the right", () => {
    show({ allowed: false });
    expect(screen.queryByRole("button", { name: "Find Prices" })).toBeNull();
  });

  it("shows what will be sent, sends only that, and waits for the answer", async () => {
    const answers = [found({ state: "pending", offers: [] }), found()];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(answers.shift()))),
    );
    const { start, user } = show();
    await user.click(screen.getByRole("button", { name: "Find Prices" }));
    expect(screen.getByLabelText(/Part Number/)).toHaveValue("GCA26800KX1");
    expect(screen.getByLabelText(/^Make/)).toHaveValue("Otis");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(start.mock.calls[0]![0]).toEqual({
      requestId: REQUEST,
      lineId: DOOR,
      partName: "Door board",
      partNumber: "GCA26800KX1",
      make: "Otis",
      model: null,
      note: null,
      again: false,
    });
    expect(await screen.findByText(/Searching the web/)).toBeInTheDocument();
    expect(await screen.findByText("US$ 45.50", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("fills in another item's name and number", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Find Prices" }));
    await user.click(screen.getByRole("combobox", { name: "Item" }));
    await user.click(await screen.findByRole("option", { name: "Roller" }));
    expect(screen.getByLabelText(/Part Number/)).toHaveValue("");
    expect(screen.getByLabelText(/What It Is/)).toHaveValue("Roller");
  });

  it("groups offers, opens links safely and says nothing is confirmed", async () => {
    const latest = found({
      offers: [
        offer(),
        offer({
          position: 1,
          match: "unsure",
          priceText: null,
          price: null,
          title: "Another board",
        }),
      ],
    });
    const { user } = show({ latest: [latest] });
    await user.click(screen.getByRole("button", { name: "Open: Door board" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Nobody has confirmed them/)).toBeInTheDocument();
    expect(within(dialog).getByRole("region", { name: "Exact Number" })).toBeInTheDocument();
    const unsure = within(dialog).getByRole("region", { name: "Not Sure" });
    expect(within(unsure).getByText("Price on request")).toBeInTheDocument();
    const link = within(dialog).getByRole("link", { name: /GCA26800KX1 board/ });
    expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("carries an offer into a new quote for its item, for the person to check and save", async () => {
    const { create, user } = show({ latest: [found()] });
    await user.click(screen.getByRole("button", { name: "Open: Door board" }));
    await user.click(await screen.findByRole("button", { name: /Add to Comparison/ }));
    expect(await screen.findByLabelText(/Seller Not In Suppliers/)).toHaveValue("Foo Lift Co.");
    expect(create).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({
      sellerName: "Foo Lift Co.",
      link: "https://www.parts.example.com/1",
      currency: "USD",
      note: expect.stringContaining("Price on the page: US$ 45.50") as string,
      lines: [
        { requestLineId: DOOR, condition: "new_original", origin: "china", quantity: "2" },
        { requestLineId: ROLLER, unitPrice: null, condition: "unknown" },
      ],
    });
  });

  it("says why a search failed and searches again with the same words", async () => {
    const failed = found({ state: "failed", failure: "budget", offers: [], note: "24 V" });
    const { start, user } = show({ latest: [failed] });
    await user.click(screen.getByRole("button", { name: "Open: Door board" }));
    expect(await screen.findByText(/search budget is spent/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search Again" }));
    expect(await screen.findByLabelText(/Details/)).toHaveValue("24 V");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(start.mock.calls[0]![0]).toMatchObject({ again: true, note: "24 V" });
  });
});
