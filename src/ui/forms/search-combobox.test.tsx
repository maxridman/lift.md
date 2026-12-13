import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { SearchCombobox } from "./search-combobox";

type Co = { idno: string; name: string };
const COMPANIES: Co[] = [
  { idno: "1003600044662", name: "AUGUSTELIFT SRL" },
  { idno: "1003600000013", name: "AUGUST CONSTRUCT SRL" },
];

function setup(load = vi.fn(async (q: string) => COMPANIES.filter((c) => c.name.includes(q)))) {
  const onSelect = vi.fn();
  renderWithIntl(
    <SearchCombobox<Co>
      aria-label="Company"
      load={load}
      debounceMs={0}
      onSelect={onSelect}
      toOption={(c) => ({ key: c.idno, label: c.name, hint: c.idno })}
    />,
  );
  return { load, onSelect, input: screen.getByRole("combobox", { name: "Company" }) };
}

describe("SearchCombobox", () => {
  it("loads options once the query is long enough and reports the pick", async () => {
    const user = userEvent.setup();
    const { load, onSelect, input } = setup();
    await user.type(input, "A");
    expect(await screen.findByText("Type at least 2 characters")).toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    await user.type(input, "UGUST");
    await waitFor(() => expect(load).toHaveBeenLastCalledWith("AUGUST"));
    const option = await screen.findByRole("option", { name: /AUGUSTELIFT SRL/ });
    expect(screen.getByRole("option", { name: /AUGUST CONSTRUCT SRL/ })).toBeInTheDocument();
    await user.click(option);
    expect(onSelect).toHaveBeenCalledWith(COMPANIES[0]);
    expect(input).toHaveValue("AUGUSTELIFT SRL");
  });

  it("says when nothing matches and when the search fails", async () => {
    const user = userEvent.setup();
    const load = vi.fn(async (q: string) => {
      if (q === "boom") throw new Error("down");
      return [] as Co[];
    });
    const { input } = setup(load);
    await user.type(input, "zz");
    expect(await screen.findByText("Nothing found")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "boom");
    expect(await screen.findByText("The search failed. Try again.")).toBeInTheDocument();
  });
});
