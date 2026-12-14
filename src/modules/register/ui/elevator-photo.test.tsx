import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { ElevatorPhoto } from "./elevator-photo";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/m/elevators/e1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
const setElevatorPhotoAction = vi.fn(async () => ({ ok: true as const, data: undefined }));
vi.mock("../actions", () => ({
  setElevatorPhotoAction: (...args: unknown[]) => setElevatorPhotoAction(...(args as [])),
}));

const ID = "0193b1a0-0000-7000-8000-000000000001";
const FILE = "0193b1a0-0000-7000-8000-0000000000f1";

function view(props: { photoFileId: string | null; canWrite: boolean }) {
  return renderWithIntl(
    <ToastProvider>
      <ElevatorPhoto elevatorId={ID} code="L-000543" {...props} />
    </ToastProvider>,
  );
}

describe("ElevatorPhoto", () => {
  it("shows nothing when there is no photo and the user can't set one", () => {
    const { container } = view({ photoFileId: null, canWrite: false });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the photo through the download route, without edit buttons for a reader", () => {
    view({ photoFileId: FILE, canWrite: false });
    expect(screen.getByRole("img")).toHaveAttribute("src", `/api/v1/files/${FILE}`);
    expect(screen.queryByRole("button", { name: /change profile photo/i })).not.toBeInTheDocument();
  });

  it("offers to add a photo when there is none, straight from the camera", async () => {
    view({ photoFileId: null, canWrite: true });
    expect(screen.getByRole("button", { name: /add lift profile photo/i })).toBeInTheDocument();
    const input = screen.getByTestId("elevator-photo-input");
    expect(input).toHaveAttribute("capture", "environment");
    await userEvent.upload(
      input,
      new File([new Uint8Array(64)], "lift.jpg", { type: "image/jpeg" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("lift.jpg")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Add files" })).toBeNull();
  });

  it("removes the photo after confirming", async () => {
    view({ photoFileId: FILE, canWrite: true });
    await userEvent.click(screen.getByRole("button", { name: /remove photo/i }));
    const dialog = await screen.findByRole("dialog", { name: "Remove this lift's photo?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove photo" }));
    expect(setElevatorPhotoAction).toHaveBeenCalledWith({ elevatorId: ID, fileId: null });
  });
});
