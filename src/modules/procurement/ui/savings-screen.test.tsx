import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { SavingLine, SavingsReport } from "../service/savings";
import { SavingsScreen } from "./savings-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/en/procurement/savings",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const line = (over: Partial<SavingLine> = {}): SavingLine => ({
  requestId: "0194f1c2-0000-7000-8000-000000000001",
  number: "PR-0007",
  orderedAt: new Date("2026-12-26T09:00:00Z"),
  requestLineId: "0194f1c2-0000-7000-8000-0000000000a1",
  name: "Encoder",
  seller: "Usual SRL",
  costBani: 530_000n,
  reference: { kind: "previous", perUnitBani: 320_000n, seller: "Usual SRL", day: "2026-11-02" },
  referenceBani: 640_000n,
  savedBani: 110_000n,
  notCounted: null,
  ...over,
});
const report = (over: Partial<SavingsReport> = {}): SavingsReport => ({
  year: 2026,
  savedBani: 110_000n,
  costBani: 530_000n,
  counted: 1,
  notCounted: 1,
  withoutQuote: 3,
  truncated: false,
  lines: [
    line(),
    line({
      requestLineId: "0194f1c2-0000-7000-8000-0000000000a2",
      name: "Lock",
      costBani: null,
      reference: null,
      referenceBani: null,
      savedBani: null,
      notCounted: "cost_unknown",
    }),
  ],
  ...over,
});

beforeEach(cleanup);

it("shows each saving with what it was held against, and why an item isn't counted", () => {
  renderWithIntl(<SavingsScreen report={report()} years={[2026]} />);
  expect(screen.getByText("Saved in 2026")).toBeInTheDocument();
  expect(screen.getByText("3 orders without a chosen quote")).toBeInTheDocument();
  expect(screen.getAllByText(/bought before from Usual SRL/).length).toBeGreaterThan(0);
  expect(screen.getAllByText("Full cost not known").length).toBeGreaterThan(0);
  expect(screen.getAllByRole("link", { name: "PR-0007" })[0]).toHaveAttribute(
    "href",
    expect.stringContaining("/procurement/requests/0194f1c2-0000-7000-8000-000000000001"),
  );
  // One year only: nothing to choose.
  expect(screen.queryByRole("combobox", { name: "Year" })).toBeNull();
});

it("offers the years, says when orders were left out, and when there are none", async () => {
  renderWithIntl(
    <SavingsScreen report={report({ lines: [], truncated: true })} years={[2027, 2026]} />,
  );
  expect(screen.getByText(/too many orders/)).toBeInTheDocument();
  expect(screen.getAllByText(/No orders with a chosen quote/).length).toBeGreaterThan(0);
  await userEvent.click(screen.getByRole("combobox", { name: "Year" }));
  expect(await screen.findByRole("option", { name: "2027" })).toBeInTheDocument();
});
