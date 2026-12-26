import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { AnswerDraft } from "../engine/supplier-answer";
import type { SupplierAnswerView } from "../service/supplier-answer";
import { QuotesCard } from "./quotes-card";

const router = { refresh: vi.fn(), push: vi.fn(), replace: vi.fn() };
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

const draft: AnswerDraft = {
  seller: "Foo Lift Co.",
  currency: "USD",
  lines: [
    {
      requestLineId: DOOR,
      unitPrice: "45.50",
      priceText: "US$ 45.50",
      minQuantity: "5 pcs",
      condition: "new_original",
    },
  ],
  delivery: "60.00",
  deliveryText: "US$ 60",
  deliveryDays: 20,
  daysText: "15-20 days",
  validText: null,
};
const answer = (over: Partial<SupplierAnswerView> = {}): SupplierAnswerView => ({
  id: "0194f1c2-0000-7000-8000-0000000000f1",
  requestId: REQUEST,
  state: "pending",
  failure: null,
  draft: null,
  ...over,
});

describe("messages to and from suppliers", () => {
  beforeEach(cleanup);
  afterEach(() => vi.unstubAllGlobals());

  const show = (options: { mayRead?: boolean; mayEdit?: boolean } = {}) => {
    const { mayRead = true, mayEdit = true } = options;
    const read = vi.fn(async (_values: unknown) => ({ ok: true as const, data: answer() }));
    const create = vi.fn(async (_values: unknown) => ({ ok: true as const, data: null }));
    const user = userEvent.setup();
    renderWithIntl(
      <ToastProvider>
        <QuotesCard
          requestId={REQUEST}
          today="2026-12-26"
          items={[
            { id: DOOR, name: "Door board", code: "KX1", quantity: "2.000", unit: "buc" },
            { id: ROLLER, name: "Roller", code: null, quantity: "1.000", unit: "buc" },
          ]}
          quotes={[]}
          paidBani={null}
          rates={[]}
          exchangeRates={[{ currency: "USD", rate: "17.000000", day: "2026-12-26" } as never]}
          suppliers={[]}
          readAnswer={mayRead ? read : null}
          lift={{ make: "Otis", model: null }}
          safety
          can={{ edit: mayEdit, recordPaid: false, settings: false }}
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
    return { read, create, user };
  };
  /** Pastes an answer whose reading ends as given. */
  const paste = async (ended: SupplierAnswerView) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(ended))),
    );
    const shown = show();
    await shown.user.click(screen.getByRole("button", { name: "Paste an Answer" }));
    await shown.user.type(screen.getByLabelText(/Supplier's Answer/), "US$ 45.50, MOQ 5 pcs");
    await shown.user.click(screen.getByRole("button", { name: "Read" }));
    await waitFor(() => expect(shown.read).toHaveBeenCalled());
    return shown;
  };

  it("writes the request, again in another language, and copies what the person made of it", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Write a Request" }));
    const text = screen.getByLabelText<HTMLTextAreaElement>("Message");
    expect(text.value).toContain("Door board");
    expect(text.value).toContain("KX1");
    expect(text.value).toContain("Otis");
    const english = text.value;
    await user.click(screen.getByRole("combobox", { name: "Language" }));
    await user.click(await screen.findByRole("option", { name: "Chinese" }));
    expect(text.value).not.toBe(english);
    expect(text.value).toContain("KX1");

    await user.clear(text);
    await user.type(text, "My own words");
    await user.click(screen.getByRole("button", { name: "Copy Text" }));
    expect(await screen.findByText("Text copied.")).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe("My own words");
  });

  it("says when the browser can't copy", async () => {
    const { user } = show();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("no"));
    await user.click(screen.getByRole("button", { name: "Write a Request" }));
    await user.click(screen.getByRole("button", { name: "Copy Text" }));
    expect((await screen.findAllByText(/Copying didn't work/)).length).toBeGreaterThan(0);
  });

  it("offers each button only to who may use it", () => {
    show({ mayRead: false });
    expect(screen.getByRole("button", { name: "Write a Request" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Paste an Answer" })).toBeNull();
    cleanup();
    show({ mayEdit: false });
    expect(screen.queryByRole("button", { name: "Write a Request" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Paste an Answer" })).toBeNull();
  });

  it("turns an answer into a new quote that nobody has saved yet", async () => {
    const { read, create, user } = await paste(answer({ state: "done", draft }));
    expect(read).toHaveBeenCalledWith({ requestId: REQUEST, answer: "US$ 45.50, MOQ 5 pcs" });
    const seller = await screen.findByLabelText(/Seller Not In Suppliers/, {}, { timeout: 5000 });
    expect(seller).toHaveValue("Foo Lift Co.");
    expect(screen.getByLabelText(/Delivery To The Border/)).toHaveValue("60.00");
    expect(screen.getByLabelText(/Delivery, Days/)).toHaveDisplayValue("20");
    const note = screen.getByLabelText<HTMLTextAreaElement>(/^Note/);
    expect(note.value).toContain("Door board: US$ 45.50, Minimum order: 5 pcs");
    expect(note.value).toContain("Delivery time: 15-20 days");
    expect(create).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({
      currency: "USD",
      supply: "import",
      // The minimum order, more than the two needed; the item not offered stays empty.
      lines: [{ requestLineId: DOOR, quantity: "5", condition: "new_original" }, {}],
    });
  });

  it("says why there is no quote, and lets the person paste again", async () => {
    const { user } = await paste(answer({ state: "failed", failure: "budget" }));
    expect(await screen.findByText(/search budget is spent/, {}, { timeout: 5000 })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Paste Again" }));
    expect(screen.getByLabelText(/Supplier's Answer/)).toBeInTheDocument();
    cleanup();
    await paste(answer({ state: "done", draft: { ...draft, lines: [] } }));
    expect(await screen.findByText(/No price for the items/, {}, { timeout: 5000 })).toBeVisible();
  });
});
