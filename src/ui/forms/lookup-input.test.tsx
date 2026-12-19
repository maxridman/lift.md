import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { LookupInput, type LookupOption } from "./lookup-input";

const LIFT: LookupOption = {
  key: "elevator:1",
  label: "BO 1000 P 1 · str. Exemplu 1",
  hint: "SRL TEST",
  values: { elevatorId: "1", projectId: null },
};

function Harness({
  load,
  onChange,
  initial = null,
}: {
  load: (q: string) => Promise<readonly LookupOption[]>;
  onChange: (o: LookupOption | null) => void;
  initial?: LookupOption | null;
}) {
  const [value, setValue] = useState<LookupOption | null>(initial);
  return (
    <>
      <label htmlFor="lookup">Elevator</label>
      <LookupInput
        id="lookup"
        value={value}
        load={load}
        onChange={(o) => {
          setValue(o);
          onChange(o);
        }}
      />
    </>
  );
}

describe("LookupInput", () => {
  it("searches, holds the pick, and clears back to the search box with focus", async () => {
    const user = userEvent.setup();
    const load = vi.fn(async () => [LIFT]);
    const onChange = vi.fn();
    renderWithIntl(<Harness load={load} onChange={onChange} />);
    await user.type(screen.getByRole("combobox", { name: "Elevator" }), "Exemplu");
    await waitFor(() => expect(load).toHaveBeenLastCalledWith("Exemplu"));
    await user.click(await screen.findByRole("option", { name: /BO 1000 P 1/ }));
    expect(onChange).toHaveBeenLastCalledWith(LIFT);
    expect(screen.getByText("BO 1000 P 1 · str. Exemplu 1")).toBeInTheDocument();
    expect(screen.getByText("SRL TEST")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Clear BO 1000 P 1 · str. Exemplu 1" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    const box = screen.getByRole("combobox", { name: "Elevator" });
    await waitFor(() => expect(box).toHaveFocus());
  });

  it("starts from a value it was given", () => {
    renderWithIntl(<Harness load={vi.fn(async () => [])} onChange={vi.fn()} initial={LIFT} />);
    expect(screen.getByText("BO 1000 P 1 · str. Exemplu 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Clear/ })).toBeInTheDocument();
  });
});
