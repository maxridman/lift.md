import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { MyFormatCard } from "./my-format-card";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/profile",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

it("saves the person's own wishes, without a voice to choose", async () => {
  const save = vi.fn(async (_values: unknown) => ({ ok: true as const, data: null }));
  const user = userEvent.setup();
  renderWithIntl(
    <ToastProvider>
      <MyFormatCard format={null} save={save} />
    </ToastProvider>,
  );
  expect(screen.getByText("As for everyone")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Change" }));
  await user.type(await screen.findByLabelText(/Instructions/), "Speak slowly.");
  expect(screen.queryByLabelText(/voice ID/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0]![0]).toMatchObject({ instructions: "Speak slowly.", version: 0 });
  expect(save.mock.calls[0]![0]).not.toHaveProperty("userId");
});
