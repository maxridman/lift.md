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
    expect(
      screen.getByRole("searchbox", { name: /lift code, address or client/i }),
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

  it("links to the full CRM", () => {
    renderHome();
    expect(screen.getByRole("link", { name: "Open the full CRM" })).toHaveAttribute("href", "/");
  });

  it("leaves out sections the user has no access to", () => {
    renderHome({ lifts: null, tasks: null });
    expect(screen.queryByText("Lifts needing attention")).not.toBeInTheDocument();
    expect(screen.queryByText("My tasks")).not.toBeInTheDocument();
  });
});
