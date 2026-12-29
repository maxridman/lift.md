import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { addDays } from "@/platform/dates";
import { ToastProvider } from "@/ui";

import { routerMock } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import type { CurrentRates, RateDay } from "../service/rates";
import { RatesButton } from "./rates-button";
import { RatesHistory } from "./rates-history";
import { RatesScreen } from "./rates-screen";
import { RateCalculator, RatesTable, rateText } from "./rates-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/currency",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const rates = (over: Partial<CurrentRates> = {}): CurrentRates => ({
  today: "2026-12-26",
  official: [
    { currency: "EUR", rate: "20.081200", day: "2026-12-26" },
    { currency: "USD", rate: "18.801000", day: "2026-12-26" },
  ],
  bank: [
    { currency: "EUR", buy: "19.900000", sell: "20.200000", day: "2026-12-26", source: "feed" },
    { currency: "USD", buy: "18.600000", sell: "18.950000", day: "2026-12-26", source: "feed" },
  ],
  ...over,
});

describe("exchange rates (ADR-107)", () => {
  it("writes a rate with four decimals and the language's separator", () => {
    expect(rateText("18.801000", "ru")).toBe("18,8010");
    expect(rateText("18.801000", "en")).toBe("18.8010");
    expect(rateText("0.123456", "en")).toBe("0.123456");
    expect(rateText("20", "ro")).toBe("20,0000");
  });

  it("shows our bank's selling rate in the top bar", () => {
    renderWithIntl(<RatesButton rates={rates()} />);
    expect(screen.getByTestId("rates-open")).toHaveAccessibleName(
      /^Exchange Rates.*FinComBank ?EUR 20\.20 ?USD 18\.95$/,
    );
  });

  it("shows the National Bank's rate until today's bank rates are typed", () => {
    const old = rates().bank.map((r) => ({ ...r, day: "2026-12-25" }));
    renderWithIntl(<RatesButton rates={rates({ bank: old })} />);
    expect(screen.getByTestId("rates-open")).toHaveAccessibleName(
      /^Exchange Rates.*NBM ?EUR 20\.08 ?USD 18\.80$/,
    );
  });

  it("dates every rate that isn't today's, each by its own day", () => {
    const [eur, usd] = rates().bank;
    const mixed = rates({
      bank: [eur!, { ...usd!, day: "2026-12-21" }],
      official: rates().official.map((r) => ({ ...r, day: "2026-12-25" })),
    });
    renderWithIntl(<RatesButton rates={mixed} />);
    expect(screen.getByTestId("rates-open")).toHaveAccessibleName(
      /^Exchange Rates.*NBM 25\.12\.2026 ?EUR 20\.08 ?USD 18\.80$/,
    );
    renderWithIntl(<RatesTable rates={mixed} />);
    expect(within(screen.getByRole("row", { name: /^EUR/ })).queryByText("26.12.2026")).toBeNull();
    expect(
      within(screen.getByRole("row", { name: /^USD/ })).getAllByText("21.12.2026"),
    ).toHaveLength(2);
  });

  it("says which rates the CRM read and which a person typed", () => {
    const [eur, usd] = rates().bank;
    const { unmount } = renderWithIntl(<RatesTable rates={rates()} />);
    expect(screen.getByText(/through AllRatesToday/)).toBeVisible();
    expect(screen.queryByText(/Entered by hand/)).toBeNull();
    unmount();
    const mixed = rates({ bank: [eur!, { ...usd!, source: "typed" }] });
    renderWithIntl(<RatesTable rates={mixed} />);
    expect(screen.getByText(/through AllRatesToday.*Entered by hand: USD\./)).toBeVisible();
  });

  it("asks for new rates when a tab wakes up on another day", () => {
    routerMock.refresh.mockClear();
    renderWithIntl(<RatesButton rates={rates({ today: "2020-01-01" })} />);
    window.dispatchEvent(new Event("focus"));
    expect(routerMock.refresh).toHaveBeenCalledTimes(1);
  });

  it("keeps the button when there are no rates at all", async () => {
    renderWithIntl(<RatesButton rates={rates({ bank: [], official: [] })} />);
    await userEvent.click(screen.getByTestId("rates-open"));
    expect(await screen.findByText("No rates yet.")).toBeVisible();
  });

  it("counts by the bank's selling rate when we buy, and by its buying rate when we sell", async () => {
    renderWithIntl(<RateCalculator rates={rates()} />);
    const foreign = screen.getByLabelText("Amount in EUR");
    const lei = screen.getByLabelText("Amount in Lei");
    expect((lei as HTMLInputElement).value.replace(/\s/g, "")).toMatch(/^2020[.,]00$/);
    await userEvent.clear(lei);
    await userEvent.type(lei, "4040");
    expect((foreign as HTMLInputElement).value).toMatch(/^200[.,]00$/);
    await userEvent.click(screen.getByRole("combobox", { name: /Operation/ }));
    await userEvent.click(await screen.findByRole("option", { name: "We Sell Currency" }));
    expect((foreign as HTMLInputElement).value).toMatch(/^203[.,]02$/);
  });

  it("says a wrong amount and a missing rate", async () => {
    renderWithIntl(<RateCalculator rates={rates({ bank: [], official: [] })} />);
    expect(screen.getByRole("status")).toHaveTextContent("There is no rate");
    await userEvent.type(screen.getByLabelText("Amount in EUR"), "abc");
    expect(screen.getByText(/Type an amount/)).toBeVisible();
  });

  it("charts the chosen currency over a week, 30 days, a quarter or a year", async () => {
    const day = (n: number) => addDays("2026-12-26", -n);
    const history: RateDay[] = [0, 6, 7, 29, 90, 364].flatMap((n) => [
      { day: day(n), currency: "EUR", official: "20.081200", buy: null, sell: n ? null : "20.2" },
      { day: day(n), currency: "TRY", official: "0.430000", buy: null, sell: null },
    ]);
    renderWithIntl(<RatesHistory history={history} today="2026-12-26" />);
    const chart = () => within(screen.getByRole("figure"));
    const points = () => chart().getAllByRole("rowheader");
    expect(points().map((r) => r.textContent)).toEqual([
      "27.11.2026",
      "19.12.2026",
      "20.12.2026",
      "26.12.2026",
    ]);
    // The bank doesn't buy here: no empty line for it.
    expect(
      chart()
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["day", "Bank Sells", "National Bank"]);
    for (const [name, count] of [
      ["Week", 2],
      ["Quarter", 5],
      ["Year", 6],
    ] as const) {
      await userEvent.click(screen.getByRole("tab", { name }));
      expect(points()).toHaveLength(count);
    }
    await userEvent.click(screen.getByRole("combobox", { name: /Currency/ }));
    await userEvent.click(await screen.findByRole("option", { name: "TRY" }));
    expect(chart().queryByText("Bank Sells")).toBeNull();
    expect(chart().getAllByText("0.4300")).toHaveLength(6);
  });

  it("offers typing the bank's rates only with the right, and sends them", async () => {
    const setAction = vi.fn(async () => ({ ok: true as const, data: null }));
    const screenOf = (canSet: boolean) => (
      <ToastProvider>
        <RatesScreen
          rates={rates({ bank: [] })}
          history={[]}
          canSet={canSet}
          setAction={setAction}
        />
      </ToastProvider>
    );
    const { unmount } = renderWithIntl(screenOf(false));
    expect(screen.queryByRole("button", { name: "Set Bank Rates" })).toBeNull();
    unmount();
    renderWithIntl(screenOf(true));
    await userEvent.click(screen.getByRole("button", { name: "Set Bank Rates" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getAllByLabelText(/Bank Buys/)[0]!, "19,9");
    await userEvent.type(within(dialog).getAllByLabelText(/Bank Sells/)[0]!, "20,2");
    await userEvent.click(within(dialog).getByRole("button", { name: /Save/ }));
    await vi.waitFor(() => expect(setAction).toHaveBeenCalledTimes(1));
    expect(setAction).toHaveBeenCalledWith(
      expect.objectContaining({
        day: "2026-12-26",
        rates: expect.arrayContaining([{ currency: "EUR", buy: "19.9", sell: "20.2" }]),
      }),
    );
  });
});
