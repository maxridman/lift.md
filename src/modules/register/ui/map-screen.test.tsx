import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { MapBuilding } from "../service/locations";
import { MapScreen } from "./map-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/map",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
vi.mock("../actions", () => ({
  markLocationCheckedAction: vi.fn(),
  requestPinLookupAction: vi.fn(),
}));
vi.mock("@/ui", async (original) => ({
  ...(await original<typeof import("@/ui")>()),
  MapView: ({ label }: { label: string }) => <div role="region" aria-label={label} />,
}));

describe("MapScreen", () => {
  it("shows the map of Moldova with the empty-state note when no building has a pin", () => {
    renderWithIntl(
      <ToastProvider>
        <MapScreen
          buildings={[]}
          unpinned={244}
          stoppedIds={[]}
          myElevatorIds={null}
          styles={{ light: "https://example.test/light", dark: "https://example.test/dark" }}
          canWrite
          initialSelected={null}
        />
      </ToastProvider>,
    );

    expect(screen.getByRole("region", { name: /map/i })).toBeInTheDocument();
    expect(screen.getByText("No pins yet")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /find missing pins/i }).length).toBeGreaterThan(0);
  });

  it("puts the pin buttons on their own row above the full-width building name", () => {
    const building: MapBuilding = {
      id: "0194f1c2-0000-7000-8000-0000000000b1",
      lat: 47.0,
      lon: 28.8,
      checked: false,
      source: "geocoded",
      precision: "house",
      type: "residential",
      addressLine: "bd. Decebal 77, a very long building name that must wrap",
      locality: "Chișinău",
      clientId: "0194f1c2-0000-7000-8000-0000000000c1",
      clientName: "Asociația de Proprietari Demo 77",
      elevators: [],
    };
    renderWithIntl(
      <ToastProvider>
        <MapScreen
          buildings={[building]}
          unpinned={0}
          stoppedIds={[]}
          myElevatorIds={null}
          styles={{ light: "https://example.test/light", dark: "https://example.test/dark" }}
          canWrite
          initialSelected={building.id}
        />
      </ToastProvider>,
    );

    const heading = screen.getByRole("heading", { name: building.addressLine });
    const move = screen.getByRole("button", { name: /move pin/i });
    expect(heading.parentElement?.contains(move)).toBe(false);
    expect(move.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
