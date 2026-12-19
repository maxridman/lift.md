import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../../tests/utils/render";
import { LoginForm } from "./login-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/login",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

/** Answers every call with a failed sign-in, so the page stays put; returns the mock. */
function server() {
  const fetchMock = vi.fn(
    async (_url: string, _init?: RequestInit) => new Response("{}", { status: 401 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function submit(remember: boolean) {
  const user = userEvent.setup();
  renderWithIntl(<LoginForm next="/" />);
  await user.type(screen.getByLabelText(/^Email or phone number/), "ana@lift.md");
  await user.type(screen.getByLabelText(/^Password/), "Secret123");
  if (remember)
    await user.click(screen.getByRole("checkbox", { name: /Remember this device for 30 days/ }));
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("alert");
}

describe("LoginForm: Remember this device (Max 2026-12-19)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("asks the server to remember the device only when ticked", async () => {
    const fetchMock = server();
    await submit(false);
    const plain = new Headers(fetchMock.mock.calls[0]![1]!.headers);
    expect(plain.get("x-lift-remember-device")).toBeNull();

    cleanup();
    fetchMock.mockClear();
    await submit(true);
    const ticked = new Headers(fetchMock.mock.calls[0]![1]!.headers);
    expect(ticked.get("x-lift-remember-device")).toBe("1");
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/auth/sign-in/email");
  });
});
