import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { KanbanBoard, type KanbanColumn, moveInLayout } from "./kanban-board";

interface Card {
  id: string;
  stage: string;
  title: string;
  locked?: boolean;
}

const columns: KanbanColumn[] = [
  { id: "todo", title: "To Do" },
  { id: "doing", title: "Doing" },
  { id: "done", title: "Done" },
];
const cards: Card[] = [
  { id: "a", stage: "todo", title: "Alpha" },
  { id: "b", stage: "todo", title: "Bravo" },
  { id: "c", stage: "doing", title: "Charlie", locked: true },
];

function board(onMove: (m: unknown) => Promise<unknown>, cols = columns) {
  return renderWithIntl(
    <KanbanBoard
      aria-label="Board"
      columns={cols}
      items={cards}
      getId={(c) => c.id}
      getColumn={(c) => c.stage}
      getLabel={(c) => c.title}
      canMove={(c) => !c.locked}
      renderCard={(c) => <span>{c.title}</span>}
      onMove={onMove}
    />,
  );
}

const titlesIn = (columnId: string) =>
  within(screen.getByTestId(`kanban-column-${columnId}`))
    .queryAllByTestId("kanban-card")
    .map((li) => li.textContent);

describe("moveInLayout", () => {
  it("moves within and across columns and clamps the place", () => {
    const l = { a: ["1", "2", "3"], b: [] as string[] };
    expect(moveInLayout(l, "3", "a", 0)).toEqual({ a: ["3", "1", "2"], b: [] });
    expect(moveInLayout(l, "1", "b", 99)).toEqual({ a: ["2", "3"], b: ["1"] });
    expect(l).toEqual({ a: ["1", "2", "3"], b: [] });
  });
});

describe("KanbanBoard", () => {
  it("shows columns with counts and an empty state", () => {
    board(vi.fn());
    expect(screen.getByRole("region", { name: "Board" })).toBeInTheDocument();
    expect(titlesIn("todo")).toEqual(["Alpha", "Bravo"]);
    expect(screen.getByText("2 cards")).toBeInTheDocument();
    expect(within(screen.getByTestId("kanban-column-done")).getByText("No Cards")).toBeVisible();
  });

  it("hides the handle and menu on cards the reader may not move", () => {
    board(vi.fn());
    expect(screen.getByRole("button", { name: "Drag Alpha" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Drag Charlie" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move Charlie" })).toBeNull();
  });

  it("moves a card through its menu, down and to another column", async () => {
    const onMove = vi.fn().mockResolvedValue(undefined);
    board(onMove);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Move Alpha" }));
    expect(await screen.findByRole("menuitem", { name: "Move Up" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.click(screen.getByRole("menuitem", { name: "Move Down" }));
    expect(onMove).toHaveBeenLastCalledWith({ id: "a", columnId: "todo", index: 1 });
    expect(titlesIn("todo")).toEqual(["Bravo", "Alpha"]);

    await user.click(screen.getByRole("button", { name: "Move Bravo" }));
    await user.click(await screen.findByRole("menuitem", { name: "Move to Done" }));
    expect(onMove).toHaveBeenLastCalledWith({ id: "b", columnId: "done", index: 0 });
    await waitFor(() => expect(titlesIn("done")).toEqual(["Bravo"]));
  });

  it("rolls a move back when saving fails", async () => {
    let reject!: (e: Error) => void;
    const onMove = vi.fn(() => new Promise((_, r) => (reject = r)));
    board(onMove);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Move Alpha" }));
    await user.click(await screen.findByRole("menuitem", { name: "Move to Doing" }));
    expect(titlesIn("doing")).toEqual(["Charlie", "Alpha"]);
    await act(async () => reject(new Error("refused")));
    expect(titlesIn("doing")).toEqual(["Charlie"]);
    expect(titlesIn("todo")).toEqual(["Alpha", "Bravo"]);
    expect(screen.getByText(/^Moving Alpha failed/)).toHaveAttribute("role", "status");
  });

  it("puts a card back quietly when the move resolves to false", async () => {
    board(vi.fn().mockResolvedValue(false));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Move Alpha" }));
    await user.click(await screen.findByRole("menuitem", { name: "Move to Doing" }));
    await waitFor(() => expect(titlesIn("todo")).toEqual(["Alpha", "Bravo"]));
    expect(screen.queryByText(/^Moving Alpha failed/)).toBeNull();
  });

  it("leaves a locked column out of the move menu", async () => {
    board(vi.fn(), [...columns.slice(0, 2), { id: "done", title: "Done", locked: true }]);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Move Alpha" }));
    expect(await screen.findByRole("menuitem", { name: "Move to Doing" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Move to Done" })).toBeNull();
  });

  it("gives focus back to the card's menu after moving it to another column", async () => {
    board(vi.fn().mockResolvedValue(undefined));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Move Bravo" }));
    await user.click(await screen.findByRole("menuitem", { name: "Move to Done" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Move Bravo" })).toHaveFocus());
  });

  it("lets the keyboard pick a card up and Escape put it back without saving", async () => {
    const onMove = vi.fn();
    board(onMove);
    const handle = screen.getByRole("button", { name: "Drag Alpha" });
    handle.focus();
    fireEvent.keyDown(handle, { code: "Space", key: " " });
    await waitFor(() => expect(handle).toHaveAttribute("aria-pressed", "true"));
    fireEvent.keyDown(handle, { code: "Escape", key: "Escape" });
    await waitFor(() => expect(handle).not.toHaveAttribute("aria-pressed", "true"));
    expect(onMove).not.toHaveBeenCalled();
    expect(titlesIn("todo")).toEqual(["Alpha", "Bravo"]);
  });
});
