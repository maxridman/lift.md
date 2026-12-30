import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { LinkUpsCard } from "./link-ups-card";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/elevators/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
const save = vi.hoisted(() => vi.fn());
vi.mock("../actions", () => ({ setElevatorLinkUpsAction: save }));

const ID = "0194f1c2-0000-7000-8000-000000000001";
type Props = Parameters<typeof LinkUpsCard>[0];
const card = (over: Partial<Props["elevator"]> = {}, props: Partial<Props> = {}) =>
  renderWithIntl(
    <ToastProvider>
      <LinkUpsCard
        elevator={{
          id: ID,
          internalCode: "L10001",
          archived: false,
          dispatcherLink: null,
          dispatcherLinkType: null,
          ups: null,
          ...over,
        }}
        canEdit
        {...props}
      />
    </ToastProvider>,
  );

describe("LinkUpsCard (ADR-118)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows what is not known, and no edit button without the permission", () => {
    card({}, { canEdit: false });
    expect(screen.getAllByText("Not specified")).toHaveLength(2);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the link type and the discharge dates, marking a due one", () => {
    card(
      { dispatcherLink: true, dispatcherLinkType: "gsm", ups: true },
      { discharge: { lastOn: null, dueOn: "2026-07-10", due: true } },
    );
    expect(screen.getByText("Yes, GSM")).toBeInTheDocument();
    expect(screen.getByText("Not recorded")).toBeInTheDocument();
    expect(screen.getByText("10.07.2026")).toBeInTheDocument();
    expect(screen.getByText("Due")).toBeInTheDocument();
  });

  it("asks for the link type only with a link, and saves", async () => {
    save.mockResolvedValue({ ok: true, data: undefined });
    const user = userEvent.setup();
    card({ dispatcherLink: false, ups: true });
    await user.click(screen.getByRole("button", { name: /edit the dispatcher link/i }));
    expect(screen.queryByLabelText(/link type/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^save/i }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ elevatorId: ID, dispatcherLink: "no", ups: "yes" }),
      ),
    );
  });
});
