import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { navigationMockFactory } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";

vi.mock("@/i18n/navigation", () => navigationMockFactory());

const app = vi.hoisted(() => ({ current: null as { initData: string; ready: () => void } | null }));
const marked = vi.hoisted(() => vi.fn());
vi.mock("../m/_field/telegram", () => ({
  loadTelegram: async () => app.current,
  markTelegram: marked,
}));

const { TelegramSignIn } = await import("./telegram-sign-in");

const replace = vi.fn();

function answer(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}

beforeEach(() => {
  app.current = { initData: "query_id=1&hash=abc", ready: vi.fn() };
  vi.stubGlobal("location", { ...window.location, replace });
});
afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
  marked.mockReset();
});

describe("TelegramSignIn (ADR-066)", () => {
  it("posts the launch data and follows the redirect", async () => {
    answer(200, { redirect: "/ro/m?lift=BO%201001%20P%201" });
    renderWithIntl(<TelegramSignIn />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/ro/m?lift=BO%201001%20P%201"));
    expect(marked).toHaveBeenCalled();
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe("/api/v1/auth/telegram");
    expect(JSON.parse(String(init?.body))).toEqual({ initData: "query_id=1&hash=abc" });
  });

  it("never follows a redirect to another site", async () => {
    answer(200, { redirect: "//evil.example/m" });
    renderWithIntl(<TelegramSignIn />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/went wrong/i);
    expect(replace).not.toHaveBeenCalled();
  });

  it("says to open it from Telegram when there is no launch data", async () => {
    app.current = null;
    renderWithIntl(<TelegramSignIn />);
    expect(await screen.findByText(/from the lift.md bot/i)).toBeInTheDocument();
  });

  it.each([
    ["telegram_not_linked", /isn't linked/i],
    ["telegram_use_browser", /in the browser/i],
    ["telegram_launch_stale", /expired/i],
  ])("maps %s to its message", async (code, text) => {
    answer(403, { code });
    renderWithIntl(<TelegramSignIn />);
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
  });

  it("asks to reopen the app when the launch was already used", async () => {
    answer(409, { code: "telegram_launch_used" });
    renderWithIntl(<TelegramSignIn />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/expired/i);
    expect(replace).not.toHaveBeenCalled();
  });

  it("offers a retry after a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    renderWithIntl(<TelegramSignIn />);
    const retry = await screen.findByRole("button", { name: /try again/i });
    answer(200, { redirect: "/ro/m" });
    retry.click();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/ro/m"));
  });
});
