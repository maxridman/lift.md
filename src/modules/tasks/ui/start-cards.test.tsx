import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { MyTasksCard, type StartTask, TodayCard, type TodayItem } from "./start-cards";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const task = (over: Partial<StartTask>): StartTask => ({
  id: "t1",
  version: 3,
  title: "Call the client",
  detail: "From: Ana",
  dueOn: "2026-12-29",
  dueMinute: 600,
  due: "today",
  href: "/tasks?task=t1",
  canSetDone: true,
  ...over,
});

function setup(
  tasks: StartTask[],
  setStatus = vi.fn(async () => ({ ok: true as const, data: undefined })),
) {
  const create = vi.fn(async () => ({ ok: true as const, data: undefined }));
  renderWithIntl(
    <ToastProvider>
      <MyTasksCard
        tasks={tasks}
        open={tasks.length}
        self="me"
        assignees={[{ value: "me", label: "Me Myself" }]}
        actions={{ setStatus: setStatus as never, create }}
      />
    </ToastProvider>,
  );
  return { setStatus, user: userEvent.setup() };
}

describe("MyTasksCard", () => {
  it("closes a task with its checkbox, on the version shown", async () => {
    const { user, setStatus } = setup([task({})]);
    const box = screen.getByRole("checkbox", { name: "Mark as done: Call the client" });
    await user.click(box);
    expect(setStatus).toHaveBeenCalledExactlyOnceWith({ id: "t1", status: "done", version: 3 });
    expect(box).toBeChecked();
    expect(await screen.findByText("Task done")).toBeInTheDocument();
  });

  it("opens the box again when closing fails", async () => {
    const failing = vi.fn(async () => ({
      ok: false as const,
      problem: { type: "about:blank", title: "x", status: 409, code: "conflict" },
    }));
    const { user } = setup([task({})], failing as never);
    const box = screen.getByRole("checkbox");
    await user.click(box);
    await waitFor(() => expect(box).not.toBeChecked());
  });

  it("only links a project board task, and says what is late", () => {
    setup([
      task({
        title: "Board task",
        canSetDone: false,
        due: "overdue",
        dueOn: "2026-12-20",
        href: "/projects/p?task=t1",
      }),
      task({ id: "t2", title: "Someday", due: "none", dueOn: null }),
    ]);
    const [late, someday] = screen.getAllByRole("listitem");
    expect(within(late!).queryByRole("checkbox")).toBeNull();
    expect(within(late!).getByRole("link").getAttribute("href")).toContain("/projects/p?task=t1");
    expect(late).toHaveTextContent("20.12.2026 (overdue)");
    expect(someday).not.toHaveTextContent("Today");
  });

  it("starts a new task for the reader", async () => {
    const { user } = setup([]);
    expect(screen.getByText("You have no open tasks.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "New Task" }));
    const form = await screen.findByRole("dialog", { name: "New Task" });
    expect(within(form).getByRole("combobox", { name: /Given To/ })).toHaveValue("Me Myself");
  });
});

describe("TodayCard", () => {
  const item = (over: Partial<TodayItem>): TodayItem => ({
    key: "m1",
    kind: "meeting",
    time: "10:00",
    title: "Weekly meeting",
    location: "Office",
    unanswered: false,
    past: false,
    href: "/tasks?view=calendar&meeting=m1",
    ...over,
  });

  it("shows the time, the place and an invitation without an answer", () => {
    renderWithIntl(
      <TodayCard
        items={[
          item({ key: "a", time: null, unanswered: true }),
          item({ kind: "task", location: null }),
        ]}
      />,
    );
    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("All day");
    expect(first).toHaveTextContent("Meeting · Office · waiting for your answer");
    expect(second).toHaveTextContent("10:00");
    expect(second).toHaveTextContent("Task");
  });

  it("says when the day is free", () => {
    renderWithIntl(<TodayCard items={[]} />);
    expect(screen.getByText("Nothing is planned for today.")).toBeInTheDocument();
  });
});
