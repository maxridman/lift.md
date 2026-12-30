import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../messages/en.json";
import { ToastProvider } from "@/ui";

import { removeUserPhotoAction, setUserPhotoAction } from "../actions";
import { squareOf, squarePhoto } from "./square-photo";
import { UserPhotoEditor } from "./user-photo-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
vi.mock("../actions", () => ({ setUserPhotoAction: vi.fn(), removeUserPhotoAction: vi.fn() }));
vi.mock("./square-photo", async (original) => ({
  ...(await original<object>()),
  squarePhoto: vi.fn(),
}));

const editor = (props: Partial<Parameters<typeof UserPhotoEditor>[0]> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ToastProvider>
        <UserPhotoEditor userId="u1" name="Ana Rusu" image={null} canChange {...props} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
const picture = new File(["x"], "me.png", { type: "image/png" });

describe("UserPhotoEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(setUserPhotoAction).mockResolvedValue({ ok: true, data: { image: "/x" } });
    vi.mocked(removeUserPhotoAction).mockResolvedValue({ ok: true, data: undefined });
  });

  it("sends the squared picture of the chosen file", async () => {
    vi.mocked(squarePhoto).mockResolvedValue("anBlZw==");
    editor();
    await userEvent.upload(screen.getByLabelText("Photo"), picture);
    expect(await screen.findByText("Photo saved")).toBeInTheDocument();
    expect(setUserPhotoAction).toHaveBeenCalledWith({ userId: "u1", jpeg: "anBlZw==" });
  });

  it("says so when the browser can't open the file, and sends nothing", async () => {
    vi.mocked(squarePhoto).mockRejectedValue(new Error("not a picture"));
    editor();
    await userEvent.upload(screen.getByLabelText("Photo"), picture);
    expect(await screen.findAllByText(/can't be opened/)).not.toHaveLength(0);
    expect(setUserPhotoAction).not.toHaveBeenCalled();
  });

  it("removes a photo", async () => {
    editor({ image: "/api/v1/users/u1/photo?v=1" });
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Photo removed")).toBeInTheDocument();
    expect(removeUserPhotoAction).toHaveBeenCalledWith({ userId: "u1" });
  });

  it("offers nothing to change on a page the reader may only see", () => {
    editor({ canChange: false });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByLabelText("Ana Rusu")).toHaveTextContent("AR");
  });
});

describe("squareOf", () => {
  it("takes the middle of a wide picture and a bit above the middle of a tall one", () => {
    expect(squareOf(400, 200)).toEqual({ x: 100, y: 0, side: 200 });
    expect(squareOf(200, 400)).toEqual({ x: 0, y: 50, side: 200 });
  });
});
