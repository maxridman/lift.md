import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import { type ElevatorRowView, ElevatorsScreen } from "./elevators-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/elevators",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
// The sticker buttons call server actions; they are not part of this test.
vi.mock("./qr-sheet-actions", () => ({ QrSheetActions: () => null }));

const row = (over: Partial<ElevatorRowView>): ElevatorRowView => ({
  id: "0194f1c2-0000-7000-8000-000000000001",
  internalCode: "L10001",
  serialNo: null,
  dispatcherLink: null,
  dispatcherLinkType: null,
  ups: null,
  kind: "passenger_elevator",
  status: "active",
  entrance: null,
  addressLine: "bd. Cuza Vodă 1",
  locality: "Chișinău",
  buildingType: "residential",
  clientId: "0194f1c2-0000-7000-8000-0000000000c1",
  clientName: "Demo 1",
  contractId: null,
  contractNumber: null,
  monthlyFeeBani: null,
  agreementKinds: [],
  contractFileMissing: false,
  draftContract: false,
  ...over,
});

describe("ElevatorsScreen", () => {
  it("shows a sortable Serial number column, a dash when the elevator has none", () => {
    renderWithIntl(
      <ElevatorsScreen
        feesVisible={false}
        page={{
          nextCursor: null,
          items: [
            row({ serialNo: "447105" }),
            row({ id: "0194f1c2-0000-7000-8000-000000000002", internalCode: "L10002" }),
          ],
        }}
      />,
    );
    const table = screen.getByRole("table");
    const headers = [...table.querySelectorAll("thead th")];
    const at = headers.findIndex((h) => h.textContent?.includes("Serial number"));
    expect(at).toBeGreaterThan(-1);
    expect(headers[at]!.querySelector("button")).not.toBeNull();
    const cells = [...table.querySelectorAll("tbody tr")].map(
      (r) => r.querySelectorAll("td")[at]?.textContent,
    );
    expect(cells).toEqual(["447105", "—"]);
  });
});
