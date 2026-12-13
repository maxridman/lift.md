import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { navigationMockFactory } from "../../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../../tests/utils/render";

vi.mock("@/i18n/navigation", () => navigationMockFactory());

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
    expect(screen.getByRole("textbox", { name: /lift code/i })).toHaveAttribute("name", "lift");
  });

  it("shows empty states for lifts and tasks", () => {
    renderHome();
    expect(screen.getByText("No lifts are assigned to you yet.")).toBeInTheDocument();
    expect(screen.getByText("No open tasks.")).toBeInTheDocument();
  });

  it("lists lifts with a stopped badge and links, and counts the rest", () => {
    renderHome({
      lifts: [
        { id: "e1", code: "L-000001", label: "str. Cuza Vodă 9", stopped: true },
        { id: "e2", code: "L-000002", label: "bd. Dacia 3", stopped: false },
      ],
      moreLifts: 5,
    });
    expect(screen.getByRole("link", { name: /L-000001/ })).toHaveAttribute(
      "href",
      "/m/elevators/e1",
    );
    expect(screen.getAllByText("Stopped")).toHaveLength(1);
    expect(screen.getByText(/5 more/)).toBeInTheDocument();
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

  it("leaves out sections the user has no access to", () => {
    renderHome({ lifts: null, tasks: null });
    expect(screen.queryByText("My lifts")).not.toBeInTheDocument();
    expect(screen.queryByText("My tasks")).not.toBeInTheDocument();
  });
});
