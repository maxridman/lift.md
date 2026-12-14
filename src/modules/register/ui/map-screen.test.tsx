import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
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
});
