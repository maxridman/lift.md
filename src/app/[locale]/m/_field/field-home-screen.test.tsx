import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { navigationMockFactory } from "../../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../../tests/utils/render";

vi.mock("@/i18n/navigation", () => navigationMockFactory());
vi.mock("@/modules/identity/preference-actions", () => ({
  setOwnLocaleAction: vi.fn(async () => ({ ok: true, data: undefined })),
}));

const { ToastProvider } = await import("@/ui");
const { FieldHomeScreen } = await import("./field-home-screen");

function renderHome(props: Partial<Parameters<typeof FieldHomeScreen>[0]> = {}) {
  return renderWithIntl(
    <ToastProvider>
      <FieldHomeScreen
        origins={["https://qr.lift.md"]}
        missingCode={null}
        lifts={[]}
        moreLifts={0}
        tasks={[]}
        {...props}
      />
    </ToastProvider>,
  );
}

describe("FieldHomeScreen (ADR-066)", () => {
  it("offers the scanner and the lift code form", () => {
    renderHome();
    expect(screen.getByRole("button", { name: /scan sticker/i })).toBeInTheDocument();
    expect(
      screen.getByRole("searchbox", { name: /code, address, client or serial number/i }),
    ).toHaveAttribute("name", "lift");
  });

  it("shows empty states for lifts and tasks", () => {
    renderHome();
    expect(
      screen.getByText("No lift is stopped and no part request is waiting."),
    ).toBeInTheDocument();
    expect(screen.getByText("No open tasks.")).toBeInTheDocument();
  });

  it("lists lifts needing attention with stopped and part badges, and counts the rest", () => {
    renderHome({
      lifts: [
        { id: "e1", code: "L-000001", label: "str. Cuza Vodă 9", stopped: true, parts: 0 },
        { id: "e2", code: "L-000002", label: "bd. Dacia 3", stopped: false, parts: 2 },
      ],
      moreLifts: 5,
    });
    expect(screen.getByText("Lifts needing attention")).toBeInTheDocument();
    expect(screen.getByText("2 parts")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /L-000001/ })).toHaveAttribute(
      "href",
      "/m/elevators/e1",
    );
    expect(screen.getAllByText("Stopped")).toHaveLength(1);
    expect(screen.getByText(/5 more/)).toBeInTheDocument();
  });

  it("lists several search matches and keeps the search text", () => {
    renderHome({
      query: "Dacia",
      found: [
        { id: "e3", code: "L-000003", label: "bd. Dacia 3 · Acme", stopped: false, parts: 0 },
        { id: "e4", code: "L-000004", label: "bd. Dacia 5 · Acme", stopped: false, parts: 0 },
      ],
    });
    expect(screen.getByRole("searchbox")).toHaveValue("Dacia");
    expect(screen.getByRole("region", { name: "Found lifts" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /L-000004/ })).toHaveAttribute(
      "href",
      "/m/elevators/e4",
    );
  });

  it("links tasks to their project and says when a code is unknown", () => {
    renderHome({
      tasks: [
        { id: "t1", projectId: "p1", projectNumber: "P-0001", title: "Mount rails", dueOn: null },
      ],
      missingCode: "L-999999",
    });
    expect(screen.getByRole("link", { name: /Mount rails/ })).toHaveAttribute(
      "href",
      "/projects/p1?task=t1",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("L-999999");
  });

  it("links office roles to the full CRM, not technicians", () => {
    const { unmount } = renderHome({ account: { name: "Ana Pop", fullCrm: true } });
    expect(screen.getByRole("link", { name: "Open the full CRM" })).toHaveAttribute("href", "/");
    unmount();
    renderHome({ account: { name: "Ion Rusu", fullCrm: false } });
    expect(screen.queryByRole("link", { name: "Open the full CRM" })).toBeNull();
  });

  it("gives everyone an account menu with profile, language and sign out", async () => {
    renderHome({ account: { name: "Ion Rusu", fullCrm: false } });
    await userEvent.click(screen.getByRole("button", { name: "user menu" }));
    expect(await screen.findByRole("menuitem", { name: /Profile/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: "Română" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Sign out/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /full CRM/ })).toBeNull();
  });

  it("opens the phone's help and the improvement request form from the account menu (ADR-100)", async () => {
    const { unmount } = renderHome({
      account: { name: "Ion Rusu", fullCrm: false, help: true, suggest: true },
    });
    await userEvent.click(screen.getByRole("button", { name: "user menu" }));
    expect(await screen.findByRole("menuitem", { name: /^Help/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Suggest an Improvement/ })).toBeInTheDocument();
    unmount();
    renderHome({ account: { name: "Ion Rusu", fullCrm: false } });
    await userEvent.click(screen.getByRole("button", { name: "user menu" }));
    await screen.findByRole("menuitem", { name: /Profile/ });
    expect(screen.queryByRole("menuitem", { name: /^Help/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Suggest an Improvement/ })).toBeNull();
  });

  it("leaves out sections the user has no access to", () => {
    renderHome({ lifts: null, tasks: null });
    expect(screen.queryByText("Lifts needing attention")).not.toBeInTheDocument();
    expect(screen.queryByText("My tasks")).not.toBeInTheDocument();
  });
});
