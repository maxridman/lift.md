import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { MyTasksScreen } from "./my-tasks-screen";
import { type ProjectActions, ProjectScreen, type ProjectView } from "./project-screen";
import { type ProjectRowView, ProjectsScreen } from "./projects-screen";
import { type TaskDetailView, TaskDrawer } from "./task-drawer";

const search = { current: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/projects",
  useSearchParams: () => search.current,
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ok = () => vi.fn(async () => ({ ok: true as const, data: undefined }));
const actions = (): ProjectActions => ({
  updateProject: ok(),
  advance: ok(),
  stepBack: ok(),
  setProjectStatus: ok(),
  createTask: ok(),
  move: ok(),
  update: ok(),
  assign: ok(),
  setStatus: ok(),
  comment: ok(),
  hideComment: ok(),
  attach: ok(),
});

const row = (over: Partial<ProjectRowView> = {}): ProjectRowView => ({
  id: "0194f1c2-0000-7000-8000-000000000001",
  number: "PR-2026-0001",
  title: "Lift for block A",
  site: "Client SRL · str. Test 1, Chișinău",
  stage: "configuration",
  status: "active",
  manager: "Ana Manager",
  plannedEnd: "2027-03-01",
  overdue: false,
  ...over,
});

const project = (over: Partial<ProjectView> = {}): ProjectView => ({
  id: "0194f1c2-0000-7000-8000-000000000001",
  number: "PR-2026-0001",
  title: "Lift for block A",
  site: "Client SRL · str. Test 1, Chișinău",
  stage: "ordering",
  status: "active",
  statusReason: null,
  managerId: null,
  manager: "Ana Manager",
  plannedStart: null,
  plannedEnd: null,
  description: null,
  version: 2,
  stages: [
    {
      kind: "configuration",
      startedAt: "2026-12-01T08:00:00Z",
      completedAt: "2026-12-05T08:00:00Z",
    },
    { kind: "ordering", startedAt: "2026-12-05T08:00:00Z", completedAt: null },
    { kind: "procurement", startedAt: null, completedAt: null },
    { kind: "installation", startedAt: null, completedAt: null },
  ],
  ...over,
});

const task = (over: Partial<TaskDetailView> = {}): TaskDetailView => ({
  id: "0194f1c2-0000-7000-8000-0000000000aa",
  projectId: "0194f1c2-0000-7000-8000-000000000001",
  version: 1,
  stage: "ordering",
  title: "Order the cabin",
  description: null,
  status: "open",
  assigneeId: null,
  assignee: "Ion Worker",
  departmentRole: null,
  department: null,
  dueOn: null,
  doneBy: null,
  doneAt: null,
  comments: [
    {
      id: "0194f1c2-0000-7000-8000-0000000000c1",
      author: "Ion Worker",
      mine: false,
      body: "Asked the factory",
      createdAt: "2026-12-06T09:00:00Z",
    },
  ],
  files: [],
  canWork: true,
  ...over,
});

function renderProject(over: {
  can?: Partial<ProjectView>;
  manage?: boolean;
  write?: boolean;
  materials?: React.ReactNode;
  prepaymentUnpaid?: { mayOverride: boolean } | null;
}) {
  const acts = actions();
  renderWithIntl(
    <ToastProvider>
      <ProjectScreen
        project={project(over.can)}
        tab="board"
        tasks={[
          {
            id: "t1",
            stage: "ordering",
            title: "Order the cabin",
            status: "open",
            owner: "Ion Worker",
            dueOn: null,
            canMove: true,
          },
        ]}
        history={[]}
        files={[]}
        openTask={null}
        staff={[]}
        assignees={[]}
        departments={[]}
        can={{ manage: over.manage ?? false, write: over.write ?? false, work: true }}
        actions={acts}
        materials={over.materials}
        prepaymentUnpaid={over.prepaymentUnpaid}
      />
    </ToastProvider>,
  );
  return acts;
}

describe("ProjectsScreen", () => {
  beforeEach(() => {
    cleanup();
    search.current = new URLSearchParams();
  });

  it("opens filtered by the overview's link: stage, status and overdue tasks", () => {
    search.current = new URLSearchParams("f.stage=ordering&f.status=active&f.overdue=1");
    renderWithIntl(
      <ToastProvider>
        <ProjectsScreen
          view="list"
          projects={[
            row({ stage: "ordering", overdue: true }),
            row({ id: "p2", number: "PR-2026-0002", stage: "ordering" }),
            row({ id: "p3", number: "PR-2026-0003", overdue: true }),
            row({
              id: "p4",
              number: "PR-2026-0004",
              stage: "ordering",
              overdue: true,
              status: "on_hold",
            }),
          ]}
          sites={[]}
          managers={[]}
          canManage={false}
          create={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByRole("link", { name: "PR-2026-0001" }).length).toBeGreaterThan(0);
    for (const n of ["PR-2026-0002", "PR-2026-0003", "PR-2026-0004"]) {
      expect(screen.queryByRole("link", { name: n })).toBeNull();
    }
  });

  it("lists projects with links and hides New Project without projects.manage", () => {
    renderWithIntl(
      <ToastProvider>
        <ProjectsScreen
          view="list"
          projects={[row()]}
          sites={[]}
          managers={[]}
          canManage={false}
          create={ok()}
        />
      </ToastProvider>,
    );
    const link = screen.getAllByRole("link", { name: "PR-2026-0001" })[0]!;
    expect(link.getAttribute("href")).toContain("/projects/0194f1c2-0000-7000-8000-000000000001");
    expect(screen.queryByRole("button", { name: "New Project" })).toBeNull();
  });

  it("shows only open projects on the board, by stage", () => {
    renderWithIntl(
      <ToastProvider>
        <ProjectsScreen
          view="board"
          projects={[row(), row({ id: "p2", number: "PR-2026-0002", status: "completed" })]}
          sites={[]}
          managers={[]}
          canManage
          create={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "New Project" })).toBeTruthy();
    const board = screen.getByRole("region", { name: "Open projects by stage" });
    expect(within(board).getByText(/PR-2026-0001/)).toBeTruthy();
    expect(within(board).queryByText(/PR-2026-0002/)).toBeNull();
  });
});

describe("ProjectScreen", () => {
  beforeEach(cleanup);

  it("shows the stage and hides manager actions without projects.manage", () => {
    renderProject({});
    expect(screen.getAllByText(/Stage: Ordering/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Complete Ordering" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New Task" })).toBeNull();
    expect(screen.getByText("Order the cabin")).toBeTruthy();
  });

  it("asks before completing a stage and sends the stage it saw", async () => {
    const acts = renderProject({ manage: true, write: true });
    expect(screen.getByRole("button", { name: "New Task" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Complete Ordering" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Complete Stage" }));
    expect(acts.advance).toHaveBeenCalledWith(
      expect.objectContaining({ id: project().id, from: "ordering" }),
    );
  });

  it("asks the accountant for a reason to leave Configuration before the prepayment is paid", async () => {
    const acts = renderProject({
      can: { stage: "configuration" },
      manage: true,
      prepaymentUnpaid: { mayOverride: true },
    });
    await userEvent.click(screen.getByRole("button", { name: "Complete Configuration" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/prepayment is not paid in full/)).toBeTruthy();
    await userEvent.type(within(dialog).getByRole("textbox"), "Client pays on Friday");
    await userEvent.click(within(dialog).getByRole("button", { name: "Complete Stage" }));
    expect(acts.advance).toHaveBeenCalledWith({
      id: project().id,
      from: "configuration",
      reason: "Client pays on Friday",
    });
  });

  it("shows open purchase requests on their stage and the materials slot on the board", () => {
    const stages = project({}).stages.map((x) =>
      x.kind === "ordering" ? { ...x, openRequests: 2 } : x,
    );
    renderProject({ can: { stages }, materials: <p>Materials here</p> });
    expect(screen.getByText("2 open requests")).toBeTruthy();
    expect(screen.getByText("Materials here")).toBeTruthy();
  });

  it("explains a hold", () => {
    renderProject({ can: { status: "on_hold", statusReason: "Waiting for the permit" } });
    expect(screen.getByText("On hold: Waiting for the permit")).toBeTruthy();
  });
});

describe("TaskDrawer", () => {
  beforeEach(cleanup);

  it("lets a worker finish the task and comment, but not edit or assign", async () => {
    const acts = actions();
    renderWithIntl(
      <ToastProvider>
        <TaskDrawer
          task={task()}
          open
          onClose={vi.fn()}
          canWrite={false}
          canComment
          projectOpen
          assignees={[]}
          departments={[]}
          actions={acts}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Asked the factory")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Mark Done" }));
    expect(acts.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: task().id, status: "done" }),
    );
  });

  it("offers no changes on a task the reader can't work on", () => {
    renderWithIntl(
      <ToastProvider>
        <TaskDrawer
          task={task({ canWork: false })}
          open
          onClose={vi.fn()}
          canWrite={false}
          canComment={false}
          projectOpen
          assignees={[]}
          departments={[]}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Mark Done" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Files" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });
});

describe("MyTasksScreen", () => {
  beforeEach(cleanup);

  it("links each task to its project with the task open", () => {
    renderWithIntl(
      <MyTasksScreen
        tasks={[
          {
            id: "0194f1c2-0000-7000-8000-0000000000aa",
            projectId: "0194f1c2-0000-7000-8000-000000000001",
            project: "PR-2026-0001 · Lift for block A",
            title: "Order the cabin",
            stage: "ordering",
            owner: "Procurement",
            dueOn: null,
          },
        ]}
      />,
    );
    const link = screen.getAllByRole("link", { name: "Order the cabin" })[0]!;
    expect(link.getAttribute("href")).toContain(
      "/projects/0194f1c2-0000-7000-8000-000000000001?task=0194f1c2-0000-7000-8000-0000000000aa",
    );
  });

  it("says when there is nothing to do", () => {
    renderWithIntl(<MyTasksScreen tasks={[]} />);
    expect(screen.getByText("No open tasks")).toBeTruthy();
  });
});
