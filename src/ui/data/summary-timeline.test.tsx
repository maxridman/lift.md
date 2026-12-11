import { getDefaultNormalizer, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../../../tests/utils/render";
import { PermissionGate } from "../patterns/permission-gate";
import { FinancialSummary } from "./financial-summary";
import { Timeline } from "./timeline";

const exact = { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) };

describe("FinancialSummary", () => {
  it("pairs each label with its formatted amount and emphasises totals", () => {
    renderWithIntl(
      <FinancialSummary
        rows={[
          { label: "Net", bani: 693000n },
          { label: "Total", bani: 831600n, emphasis: true },
          { label: "Due", bani: 0n, tone: "danger" },
        ]}
      />,
    );
    const terms = screen.getAllByRole("term").map((t) => t.textContent);
    expect(terms).toEqual(["Net", "Total", "Due"]);
    expect(screen.getByText("6 930,00 lei", exact)).toBeInTheDocument();
    const total = screen.getByText("Total").parentElement!;
    expect(total).toHaveClass("font-semibold");
    expect(within(total).getByText("8 316,00 lei", exact)).toBeInTheDocument();
  });
});

describe("Timeline", () => {
  it("renders items in the given order with actor and summary", () => {
    renderWithIntl(
      <Timeline
        items={[
          { id: "1", at: "11.12.2026", actor: "Pavel", summary: "Idle reported" },
          { id: "2", at: "10.12.2026", summary: "Visit logged" },
        ]}
        footer={<span>more</span>}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Idle reported");
    expect(items[0]).toHaveTextContent("· Pavel");
    expect(items[1]).not.toHaveTextContent("·");
    expect(screen.getByText("more")).toBeInTheDocument();
  });
});

describe("PermissionGate", () => {
  it("shows children only with the permission, else the fallback", () => {
    const { rerender } = renderWithIntl(
      <PermissionGate
        permissions={new Set(["billing.read"])}
        permission="billing.read"
        fallback={<span>no</span>}
      >
        <span>yes</span>
      </PermissionGate>,
    );
    expect(screen.getByText("yes")).toBeInTheDocument();
    rerender(
      <PermissionGate
        permissions={new Set<string>()}
        permission="billing.read"
        fallback={<span>no</span>}
      >
        <span>yes</span>
      </PermissionGate>,
    );
    expect(screen.queryByText("yes")).toBeNull();
    expect(screen.getByText("no")).toBeInTheDocument();
  });
});
