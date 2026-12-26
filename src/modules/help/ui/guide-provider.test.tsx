import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pathnameRef } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import { announceSaved, ToastProvider } from "@/ui";
import type { HelpGuideView } from "../engine/guide";
import { GuideButton } from "./guide-button";
import { GuideProvider } from "./guide-provider";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const guide: HelpGuideView = {
  id: "create-task",
  howTo: 0,
  title: "How to give a task",
  steps: [
    { text: "Press New Task.", page: "/tasks", target: "tasks.new", kind: "open" },
    { text: "Write the task.", page: "/tasks", target: "task-create.title", kind: "fill" },
    { text: "Save it.", page: "/tasks", target: "task-create.submit", kind: "commit" },
  ],
};

const opened = vi.fn();
const saved = vi.fn();

function show(controls = true, shownGuide = guide) {
  return renderWithIntl(
    <ToastProvider>
      <GuideProvider>
        <GuideButton guide={shownGuide} />
        {controls ? (
          <>
            <button data-guide="tasks.new" onClick={opened}>
              New Task
            </button>
            <div data-guide="task-create.title">
              <input aria-label="Task" />
            </div>
            <button data-guide="task-create.submit" onClick={saved}>
              Save
            </button>
          </>
        ) : null}
      </GuideProvider>
    </ToastProvider>,
  );
}

const start = () => fireEvent.click(screen.getByTestId("guide-create-task"));
const bubble = () => screen.findByTestId("guide-bubble", undefined, { timeout: 3_000 });
const atStep = (n: number) =>
  waitFor(
    () => expect(screen.getByTestId("guide-bubble").getAttribute("data-guide-step")).toBe(`${n}`),
    { timeout: 3_000 },
  );
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

describe("on-screen guide", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    pathnameRef.current = "/tasks";
    // jsdom lays nothing out: give every element a size, so controls count as shown.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 10, 100, 30),
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    opened.mockClear();
    saved.mockClear();
  });

  it("presses what only opens, waits at what saves, and ends when the person saves", async () => {
    show();
    start();
    expect((await bubble()).textContent).toContain("Press New Task.");
    next();
    await atStep(1);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByLabelText("Task"));
    next();
    await atStep(2);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(saved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // Refused or still running: the press alone does not end the guide.
    await act(() => new Promise((done) => setTimeout(done, 500)));
    expect(screen.getByTestId("guide-bubble")).toBeTruthy();
    act(() => announceSaved());
    await waitFor(() => expect(screen.queryByTestId("guide-bubble")).toBeNull(), {
      timeout: 4_000,
    });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem("crm-guide")).toBeNull();
  });

  it("goes on without closing a card that is already open", async () => {
    const { container } = show();
    const button = container.querySelector('[data-guide="tasks.new"]')!;
    const card = document.createElement("details");
    card.open = true;
    const title = document.createElement("summary");
    title.dataset.guide = "tasks.new";
    card.append(title);
    button.before(card);
    start();
    await bubble();
    next();
    await atStep(1);
    expect(card.open).toBe(true);
  });

  it("stops on Esc without the key reaching the window under it", async () => {
    show();
    start();
    await bubble();
    const under = vi.fn();
    document.addEventListener("keydown", under);
    fireEvent.keyDown(document.body, { key: "Escape" });
    document.removeEventListener("keydown", under);
    await waitFor(() => expect(screen.queryByTestId("guide-bubble")).toBeNull());
    expect(under).not.toHaveBeenCalled();
  });

  it("links to the step's page from another page, and goes on there", async () => {
    pathnameRef.current = "/help/tasks";
    show();
    start();
    expect((await bubble()).getAttribute("data-guide-state")).toBe("elsewhere");
    expect(screen.getByRole("link", { name: "Open the Page" }).getAttribute("href")).toBe("/tasks");
  });

  it("says so when the control is not on the page", async () => {
    show(false);
    start();
    await waitFor(
      () =>
        expect(screen.getByTestId("guide-bubble").getAttribute("data-guide-state")).toBe("missing"),
      { timeout: 6_000 },
    );
    expect(screen.getByRole("button", { name: "Skip Step" })).toBeTruthy();
  }, 10_000);

  it("passes over an optional control that is not there", async () => {
    const [first, field, save] = guide.steps;
    show(true, {
      ...guide,
      steps: [{ ...first!, target: "clients.register-search", optional: true }, field!, save!],
    });
    start();
    await atStep(1);
  });

  it("steps aside while the person has the control's list open", async () => {
    show();
    start();
    await bubble();
    next();
    await atStep(1);
    const input = screen.getByLabelText("Task");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    const root = document.documentElement;
    await waitFor(() => expect(root.hasAttribute("data-guide-choosing")).toBe(true));
    // Esc is the list's own now.
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.getByTestId("guide-bubble")).toBeTruthy();
    act(() => input.setAttribute("aria-expanded", "false"));
    await waitFor(() => expect(root.hasAttribute("data-guide-choosing")).toBe(false));
  });

  it.each([
    ["damaged", "{"],
    ["another language", JSON.stringify({ guide, index: 0, locale: "ru", at: Date.now() })],
    ["too old", JSON.stringify({ guide, index: 0, locale: "en", at: Date.now() - 31 * 60_000 })],
    ["the wrong shape", JSON.stringify({ index: 0, locale: "en", at: Date.now() })],
    [
      "from an older version",
      JSON.stringify({ guide: { ...guide, steps: [{}] }, index: 0, locale: "en", at: Date.now() }),
    ],
  ])("does not resume a stored guide that is %s", async (_name, stored) => {
    window.sessionStorage.setItem("crm-guide", stored);
    show();
    await act(() => new Promise((done) => setTimeout(done, 300)));
    expect(screen.queryByTestId("guide-bubble")).toBeNull();
  });

  it("ignores another action's save before the person pressed this one", async () => {
    show(true, { ...guide, steps: [guide.steps[2]!] });
    start();
    await bubble();
    act(() => announceSaved());
    expect(screen.getByTestId("guide-bubble")).toBeTruthy();
  });

  it("goes between the field and the bubble with F6", async () => {
    show();
    start();
    await bubble();
    next();
    await atStep(1);
    const input = screen.getByLabelText("Task");
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.keyDown(input, { key: "F6" });
    expect(screen.getByTestId("guide-bubble").contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "F6" });
    expect(document.activeElement).toBe(input);
  });

  it("treats a switched-off button as not there, and keeps a control's own ARIA", async () => {
    const { container } = show();
    const button = container.querySelector<HTMLButtonElement>('[data-guide="tasks.new"]')!;
    button.setAttribute("aria-expanded", "false");
    start();
    await bubble();
    await act(() => new Promise((done) => setTimeout(done, 700)));
    expect(button.getAttribute("aria-expanded")).toBe("false");
    button.disabled = true;
    await waitFor(
      () =>
        expect(screen.getByTestId("guide-bubble").getAttribute("data-guide-state")).toBe("missing"),
      { timeout: 6_000 },
    );
  }, 10_000);

  it("shows no button outside the office shell", () => {
    renderWithIntl(<GuideButton guide={guide} />);
    expect(screen.queryByTestId("guide-create-task")).toBeNull();
  });
});
