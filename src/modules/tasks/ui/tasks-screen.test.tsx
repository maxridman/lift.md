import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { TasksScreen, type TaskView } from "./tasks-screen";

const search = { current: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/tasks",
  useSearchParams: () => search.current,
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ok = vi.fn(async () => ({ ok: true as const, data: undefined }));
const LIFT = "0193f1c2-0000-7000-8000-0000000000e1";
const PROJECT = "0193f1c2-0000-7000-8000-0000000000a1";
const create = vi.fn<(v: unknown) => Promise<{ ok: true; data: { id: string } }>>(async () => ({
  ok: true,
  data: { id: "t" },
}));
const update = vi.fn<(v: unknown) => Promise<{ ok: true; data: undefined }>>(async () => ({
  ok: true,
  data: undefined,
}));
const searchTargets = vi.fn(async () => ({
  ok: true as const,
  data: [
    { kind: "elevator" as const, id: LIFT, label: "L10001 · str. Ismail 5", hint: "ACC" },
    { kind: "project" as const, id: PROJECT, label: "PRJ-0004 · Mall Lift", hint: null },
  ],
}));
const actions = {
  searchTargets,
  create,
  update,
  setStatus: ok,
  addNote: ok,
  setReminder: ok,
  stopReminder: ok,
  loadNotes: vi.fn(async () => ({
    ok: true as const,
    data: [
      { id: "n1", body: "Called, no answer", author: "Ana", createdAt: "2026-12-15T08:00:00Z" },
    ],
  })),
};

const task = (over: Partial<TaskView>): TaskView => ({
  id: "0193f1c2-0000-7000-8000-000000000001",
  version: 1,
  title: "Send the offer",
  description: null,
  status: "open",
  assignee: "Ion",
  givenBy: "Ana",
  dueOn: null,
  dueMinute: null,
  remindBefore: [],
  createdAt: "2026-12-14T08:00:00Z",
  doneAt: null,
  source: "crm",
  priority: "standard",
  overdue: false,
  about: null,
  href: null,
  latestNote: null,
  notes: 0,
  reminders: [],
  canSetDone: true,
  canReopen: true,
  canCancel: true,
  canEdit: true,
  canRelink: true,
  canRemindAssignee: true,
  ...over,
});

const render = (tasks: TaskView[], openTaskId: string | null = null) =>
  renderWithIntl(
    <ToastProvider>
      <TasksScreen
        side="mine"
        tasks={tasks}
        counts={{ mine: tasks.length }}
        canSeeAll={false}
        assignees={[{ value: "0193f1c2-0000-7000-8000-0000000000b1", label: "Ion" }]}
        openTaskId={openTaskId}
        actions={actions}
      />
    </ToastProvider>,
  );

describe("TasksScreen", () => {
  beforeEach(() => {
    cleanup();
    search.current = new URLSearchParams();
  });

  it("shows priority, an overdue due date and the latest note on the row", () => {
    render([
      task({
        priority: "urgent",
        dueOn: "2026-12-10",
        overdue: true,
        latestNote: { body: "Try after lunch", author: "Ana", createdAt: "2026-12-15T09:00:00Z" },
      }),
    ]);
    expect(screen.getAllByText("Urgent").length).toBeGreaterThan(0);
    expect(screen.getAllByText("(Overdue)", { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ana: Try after lunch").length).toBeGreaterThan(0);
  });

  it("opens a project task on its project and filters by source", () => {
    search.current = new URLSearchParams("f.source=project");
    render([
      task({ id: "a", title: "General one" }),
      task({
        id: "b",
        title: "Order the rails",
        source: "project",
        href: "/projects/p1?task=b",
        about: { kind: "project", id: "p1", label: "PRJ-0001 · Lift", href: "/projects/p1" },
      }),
    ]);
    expect(screen.queryByText("General one")).toBeNull();
    const link = screen.getAllByRole("link", { name: "Order the rails" })[0]!;
    expect(link).toHaveAttribute("href", expect.stringContaining("/projects/p1?task=b"));
  });

  it("loads the notes in the drawer and sets a reminder", async () => {
    const user = userEvent.setup();
    render([task({})], "0193f1c2-0000-7000-8000-000000000001");
    const drawer = await screen.findByRole("dialog", { name: "Send the offer" });
    expect(await within(drawer).findByText("Called, no answer")).toBeInTheDocument();
    await user.type(within(drawer).getByLabelText("New note"), "Sent by email");
    await user.click(within(drawer).getByRole("button", { name: "Add Note" }));
    expect(actions.addNote).toHaveBeenCalledWith({
      taskId: "0193f1c2-0000-7000-8000-000000000001",
      body: "Sent by email",
    });
    await user.click(within(drawer).getByRole("button", { name: "Remind" }));
    expect(await screen.findByRole("dialog", { name: "Remind" })).toBeInTheDocument();
  });

  it("links a new task to an elevator found by search", async () => {
    const user = userEvent.setup();
    render([]);
    await user.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    const form = await screen.findByRole("dialog", { name: "New Task" });
    await user.type(within(form).getByRole("textbox", { name: /^Task/ }), "Check the doors");
    await user.click(within(form).getByRole("combobox", { name: /^Given To/ }));
    await user.click(await screen.findByRole("option", { name: "Ion" }));
    await user.type(within(form).getByLabelText(/Elevator or Project/), "Ismail");
    await user.click(await screen.findByRole("option", { name: /L10001/ }));
    expect(within(form).getByText("L10001 · str. Ismail 5")).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    expect(searchTargets).toHaveBeenCalledWith({ q: "Ismail" });
    expect(create.mock.calls[0]![0]).toMatchObject({
      title: "Check the doors",
      elevatorId: LIFT,
      projectId: null,
    });
  });

  it("moves a task from its elevator to a project in the edit form", async () => {
    const user = userEvent.setup();
    render(
      [
        task({
          about: {
            kind: "elevator",
            id: LIFT,
            label: "L10001 · str. Ismail 5",
            href: `/register/elevators/${LIFT}`,
          },
        }),
      ],
      "0193f1c2-0000-7000-8000-000000000001",
    );
    const drawer = await screen.findByRole("dialog", { name: "Send the offer" });
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("dialog", { name: "Edit" });
    await user.click(within(form).getByRole("button", { name: "Clear L10001 · str. Ismail 5" }));
    await user.type(within(form).getByLabelText(/Elevator or Project/), "Mall");
    await user.click(await screen.findByRole("option", { name: /PRJ-0004/ }));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![0]).toMatchObject({ elevatorId: null, projectId: PROJECT });
  });

  it("leaves the link out of the edit form when the reader can't change it", async () => {
    const user = userEvent.setup();
    update.mockClear();
    render([task({ canRelink: false })], "0193f1c2-0000-7000-8000-000000000001");
    const drawer = await screen.findByRole("dialog", { name: "Send the offer" });
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("dialog", { name: "Edit" });
    expect(within(form).queryByLabelText(/Elevator or Project/)).toBeNull();
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![0]).not.toHaveProperty("elevatorId");
  });
});
