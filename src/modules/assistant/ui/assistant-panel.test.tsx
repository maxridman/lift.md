import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { pathnameRef } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import { ToastProvider } from "@/ui";
import type { QuestionView } from "../service/ask";
import { AssistantPanel, type AssistantPanelProps } from "./assistant-panel";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ID = "019b0000-0000-7000-8000-000000000001";
const view = (over: Partial<QuestionView> = {}): QuestionView => ({
  id: ID,
  conversationId: ID,
  text: "How do I confirm a stop?",
  spoken: false,
  state: "answered",
  answer: "Open Stops and press Confirm.",
  companyRule: false,
  failure: null,
  articles: [{ id: "stops", title: "Stops" }],
  guide: { id: "stops-confirm", title: "How to confirm a stop" },
  speech: "none",
  ...over,
});
const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });

type Load = AssistantPanelProps["actions"]["load"];

function setup(history: QuestionView[] = [], change?: (load: Mock<Load>) => void) {
  const props = {
    actions: {
      ask: vi.fn<AssistantPanelProps["actions"]["ask"]>(() =>
        ok(view({ state: "pending", answer: null, articles: [], guide: null })),
      ),
      load: vi.fn<Load>(() => ok(history)),
      speak: vi.fn<AssistantPanelProps["actions"]["speak"]>(() => ok(view({ speech: "pending" }))),
      guide: vi.fn<AssistantPanelProps["actions"]["guide"]>(() =>
        ok({ id: "stops-confirm", howTo: 0, title: "How", steps: [] }),
      ),
    },
    onShow: vi.fn(),
    onClose: vi.fn(),
    suggestHref: (path: string) => `/suggestions?page=${path}`,
  };
  change?.(props.actions.load);
  renderWithIntl(
    <ToastProvider>
      <AssistantPanel {...props} />
    </ToastProvider>,
  );
  return props;
}
const answerWith = (q: QuestionView) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json(q))),
  );

describe("AssistantPanel", () => {
  beforeEach(() => {
    pathnameRef.current = "/servicing/idle-periods";
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("sends a question with the window it is asked from and waits for the answer", async () => {
    answerWith(view());
    const { actions } = setup();
    await userEvent.type(screen.getByLabelText("Your question"), "How do I confirm a stop?{Enter}");
    expect(actions.ask).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "How do I confirm a stop?",
        path: "/servicing/idle-periods",
        speak: false,
      }),
    );
    expect(await screen.findByText("Looking in the Help")).toBeTruthy();
    expect(
      await screen.findByText("Open Stops and press Confirm.", undefined, { timeout: 2000 }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Stops" }).getAttribute("href")).toContain(
      "/help/stops",
    );
  });

  it("closes and plays the guide on Show Me", async () => {
    const { actions, onShow, onClose } = setup([view()]);
    await userEvent.click(await screen.findByTestId("assistant-show"));
    expect(actions.guide).toHaveBeenCalledWith({ guideId: "stops-confirm" });
    await waitFor(() => expect(onShow).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it("offers an improvement request when the help has no answer", async () => {
    setup([view({ state: "not_covered", answer: null, articles: [], guide: null })]);
    expect(await screen.findByText("The Help doesn't cover this yet.")).toBeTruthy();
    expect(screen.getByTestId("assistant-suggest")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Listen" })).toBeNull();
  });

  it("says why there is no answer", async () => {
    setup([view({ state: "failed", failure: "not_heard", text: null, answer: null })]);
    expect(await screen.findByText(/Nothing was heard/)).toBeTruthy();
  });

  it("reads an answer aloud on request and plays it when it is ready", async () => {
    answerWith(view({ speech: "ready" }));
    const { actions } = setup([view()]);
    await userEvent.click(await screen.findByRole("button", { name: "Listen" }));
    expect(actions.speak).toHaveBeenCalledWith({ id: ID });
    const audio = await screen.findByLabelText("The answer read aloud", undefined, {
      timeout: 2000,
    });
    expect(audio.getAttribute("src")).toBe(`/api/v1/assistant/questions/${ID}/speech`);
    expect((audio as HTMLAudioElement).autoplay).toBe(true);
  });

  it("closes on Escape and gives the window its room back", async () => {
    const { onClose } = setup();
    expect(document.body.classList.contains("xl:pe-96")).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
    cleanup();
    expect(document.body.classList.contains("xl:pe-96")).toBe(false);
  });

  it("says so when the conversation can't be loaded", async () => {
    const { actions } = setup([], (load) =>
      load.mockResolvedValue({
        ok: false,
        problem: { type: "about:blank", title: "x", status: 500, code: "internal", requestId: "" },
      }),
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(actions.load).toHaveBeenCalled();
  });

  it("closes when a link is followed on a phone, where it covers the window", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const { onClose } = setup([view()]);
    await userEvent.click(await screen.findByRole("link", { name: "Stops" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("stays open when a link is followed on a wide screen", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { onClose } = setup([view()]);
    await userEvent.click(await screen.findByRole("link", { name: "Stops" }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps the keyboard in the panel after Listen", async () => {
    answerWith(view({ speech: "pending" }));
    setup([view()]);
    await userEvent.click(await screen.findByRole("button", { name: "Listen" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Your question"));
  });

  // Last: the new conversation is remembered for the rest of the visit.
  it("comes back to the new conversation, not to the one before", async () => {
    setup([view()]);
    await screen.findByText("Open Stops and press Confirm.");
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    cleanup();
    const { actions } = setup([view()]);
    await waitFor(() => expect(actions.load).toHaveBeenCalled());
    expect(await screen.findByText(/^Ask how to do something/)).toBeTruthy();
    expect(screen.queryByText("Open Stops and press Confirm.")).toBeNull();
  });
});
