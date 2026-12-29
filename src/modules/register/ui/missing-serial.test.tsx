import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ShellProvider, ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { addElevatorSerialSchema } from "../schemas";
import type { ElevatorQr } from "../service/qr";
import type { ElevatorDetail } from "../service/queries";
import { ElevatorDetailScreen } from "./elevator-detail-screen";
import { FieldElevatorScreen } from "./field-elevator-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/elevators/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
const add = vi.hoisted(() => vi.fn());
vi.mock("../actions", () => ({ updateElevatorAction: vi.fn(), addElevatorSerialAction: add }));
vi.mock("./elevator-qr-card", () => ({ ElevatorQrCard: () => null }));
vi.mock("./elevator-photo", () => ({ ElevatorPhoto: () => null }));

const elevator = (over: Partial<ElevatorDetail>) =>
  ({
    id: "0194f1c2-0000-7000-8000-000000000001",
    internalCode: "L10001",
    kind: "passenger_elevator",
    status: "active",
    serialNo: null,
    archived: false,
    monthlyFeeBani: null,
    ...over,
  }) as unknown as ElevatorDetail;

const ASK = "No serial number";
const office = (over: Partial<ElevatorDetail>, permissions: string[] = []) =>
  renderWithIntl(
    <ToastProvider>
      <ShellProvider
        initialPrefs={{ sidebarCollapsed: false, density: "comfortable" } as never}
        permissions={permissions}
      >
        <ElevatorDetailScreen elevator={elevator(over)} feesVisible={false} qr={{} as ElevatorQr} />
      </ShellProvider>
    </ToastProvider>,
  );

const field = (over: Partial<ElevatorDetail>) =>
  renderWithIntl(
    <ToastProvider>
      <FieldElevatorScreen elevator={elevator(over)} canAddSerial />
    </ToastProvider>,
  );

describe("an elevator without a serial number (Max, 2026-12-30)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reminds on the elevator page and saves the number from there", async () => {
    add.mockResolvedValue({ ok: true, data: undefined });
    office({}, ["register.elevator.serial"]);
    expect(screen.getByText(ASK)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add serial number" }));
    await userEvent.type(await screen.findByRole("textbox", { name: /^Serial number/ }), "447105");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({ elevatorId: elevator({}).id, serialNo: "447105" }),
    );
  });

  it("shows the notice without the button to someone who can't add it", () => {
    office({});
    expect(screen.getByText(ASK)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add serial number" })).toBeNull();
  });

  it("stays quiet once the number is there, or the elevator is out of use", () => {
    office({ serialNo: "447105" });
    office({ status: "decommissioned" });
    expect(screen.queryByText(ASK)).toBeNull();
  });

  it("asks on the phone page too, and shows the number there once it is known", async () => {
    const { unmount } = field({});
    expect(screen.getByText(ASK)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add serial number" })).toBeInTheDocument();
    unmount();
    field({ serialNo: "447105" });
    expect(screen.queryByText(ASK)).toBeNull();
    await userEvent.click(screen.getByText("Equipment"));
    expect(await screen.findByText("447105")).toBeInTheDocument();
  });

  it("accepts any format but not an empty number", () => {
    const elevatorId = elevator({}).id;
    for (const serialNo of ["", "  "])
      expect(addElevatorSerialSchema.safeParse({ elevatorId, serialNo }).success).toBe(false);
    for (const serialNo of ["447105", "AB-12"])
      expect(addElevatorSerialSchema.parse({ elevatorId, serialNo }).serialNo).toBe(serialNo);
  });
});
