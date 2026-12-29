import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { MultiSelect } from "./multi-select";

const PEOPLE = [
  { value: "a", label: "Ana Rusu" },
  { value: "b", label: "Ion Ciobanu" },
  { value: "c", label: "Maria Lungu" },
];

function Harness({
  initial = [],
  max,
  onChange,
}: {
  initial?: string[];
  max?: number;
  onChange: (v: string[]) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <MultiSelect
      aria-label="Participants"
      options={PEOPLE}
      value={value}
      max={max}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

describe("MultiSelect", () => {
  it("adds picks as chips and keeps the list open for more", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(<Harness onChange={onChange} />);
    await user.click(screen.getByRole("combobox", { name: "Participants" }));
    await user.click(await screen.findByRole("option", { name: "Ion Ciobanu" }));
    expect(onChange).toHaveBeenLastCalledWith(["b"]);
    await user.click(await screen.findByRole("option", { name: "Ana Rusu" }));
    expect(onChange).toHaveBeenLastCalledWith(["b", "a"]);
    expect(screen.getByRole("button", { name: "Remove Ion Ciobanu" })).toBeInTheDocument();
  });

  it("filters by typing", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness onChange={vi.fn()} />);
    await user.type(screen.getByRole("combobox", { name: "Participants" }), "mar");
    expect(await screen.findByRole("option", { name: "Maria Lungu" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Ana Rusu" })).toBeNull();
  });

  it("removes a pick with its chip button", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(<Harness initial={["a", "c"]} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Remove Ana Rusu" }));
    expect(onChange).toHaveBeenLastCalledWith(["c"]);
    expect(screen.queryByRole("button", { name: "Remove Ana Rusu" })).toBeNull();
  });

  it("disables the rest of the list once the limit is reached", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness initial={["a"]} max={1} onChange={vi.fn()} />);
    await user.click(screen.getByRole("combobox", { name: "Participants" }));
    expect(await screen.findByRole("option", { name: "Ion Ciobanu" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});
