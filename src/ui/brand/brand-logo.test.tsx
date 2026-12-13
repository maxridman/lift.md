import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BrandLogo } from "./brand-logo";

describe("BrandLogo", () => {
  it("renders the word mark at the section-title size by default (sidebar)", () => {
    render(<BrandLogo />);
    const logo = screen.getByText("lift", { exact: false });
    expect(logo).toHaveClass("text-section-title");
    expect(logo).not.toHaveClass("text-logo-hero");
  });

  it("renders the large word mark for the sign-in pages", () => {
    render(<BrandLogo size="lg" />);
    const logo = screen.getByText("lift", { exact: false });
    expect(logo).toHaveClass("text-logo-hero");
    expect(logo).not.toHaveClass("text-section-title");
    expect(logo).toHaveTextContent("lift.md");
  });
});
