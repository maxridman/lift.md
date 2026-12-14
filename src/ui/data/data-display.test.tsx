import { getDefaultNormalizer, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../tests/utils/render";
import en from "../../../messages/en.json";
import { DateText } from "./date-text";
import { DescriptionList } from "./description-list";
import { KpiCard } from "./kpi-card";
import { MoneyText } from "./money-text";
import { EmptyState, ErrorState } from "./states";
import { StatusBadge } from "./status-badge";
import { STATUS_MAP } from "./status-map";

describe("MoneyText", () => {
  it("formats bani and colours negatives", () => {
    renderWithIntl(
      <>
        <MoneyText bani={123456n} />
        <MoneyText bani={-5000n} />
      </>,
    );
    const exact = { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) };
    expect(screen.getByText("1\u00a0234,56\u00a0lei", exact)).not.toHaveClass("text-danger");
    expect(screen.getByText("\u221250,00\u00a0lei", exact)).toHaveClass("text-danger");
  });

  it("shows a short amount with the full one on hover", () => {
    renderWithIntl(<MoneyText bani={78_305_000n} compact />);
    const exact = { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) };
    expect(screen.getByText("783k\u00a0lei", exact)).toHaveAttribute(
      "title",
      "783\u00a0050,00\u00a0lei",
    );
  });
});

describe("DateText", () => {
  it("renders dd.MM.yyyy with a machine-readable dateTime", () => {
    renderWithIntl(<DateText value="2026-03-05" />);
    const el = screen.getByText("05.03.2026");
    expect(el.tagName).toBe("TIME");
    expect(el).toHaveAttribute("datetime", "2026-03-05");
  });

  it("renders relative time with the exact time as title", () => {
    renderWithIntl(<DateText value="2026-12-11T08:00:00Z" format="relative" />);
    const el = screen.getByText(/hours ago/);
    expect(el).toHaveAttribute("title", "11.12.2026 10:00");
  });
});

describe("StatusBadge", () => {
  it("shows the translated label for a status", () => {
    renderWithIntl(<StatusBadge domain="statementVersion" status="signed" />);
    expect(screen.getByText("Signed")).toHaveAttribute("data-status", "signed");
  });

  it("has a message for every mapped status in every domain", () => {
    for (const [domain, statuses] of Object.entries(STATUS_MAP)) {
      for (const status of Object.keys(statuses)) {
        const msgs = en.status as Record<string, Record<string, string>>;
        expect(msgs[domain]?.[status], `${domain}.${status}`).toBeTruthy();
      }
    }
  });
});

describe("DescriptionList and KpiCard", () => {
  it("renders terms with a dash for empty values", () => {
    renderWithIntl(<DescriptionList items={[{ label: "IDNO", value: null }]} />);
    expect(screen.getByText("IDNO").tagName).toBe("DT");
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("KpiCard becomes a link when href is set", () => {
    renderWithIntl(
      <KpiCard
        label="Overdue"
        value="12"
        href="/finance"
        delta={{ text: "+3", direction: "up", good: false }}
      />,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/finance");
    expect(screen.getByText("+3")).toHaveClass("text-danger");
  });
});

describe("EmptyState and ErrorState", () => {
  it("ErrorState shows code and request id and retries", async () => {
    const onRetry = vi.fn();
    renderWithIntl(
      <ErrorState code="register.client_not_found" requestId="r-42" onRetry={onRetry} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    expect(screen.getByText("register.client_not_found · request r-42")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("EmptyState renders title and action", () => {
    renderWithIntl(
      <EmptyState title="No clients yet" action={<button type="button">Add</button>} />,
    );
    expect(screen.getByText("No clients yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });
});
