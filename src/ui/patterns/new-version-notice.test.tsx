import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import { NEW_VERSION_CHECK_MS, NewVersionNotice } from "./new-version-notice";

let pathname = "/clients";
vi.mock("@/i18n/navigation", () => ({ usePathname: () => pathname }));

let visibility: DocumentVisibilityState = "visible";
let serverBuild: string | null = "build-1";
const fetchMock = vi.fn(async () => Response.json({ build: serverBuild }));
const reload = vi.fn();

function renderNotice(build: string | null = "build-1") {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <NewVersionNotice build={build} />
    </NextIntlClientProvider>,
  );
}

async function tick(ms = NEW_VERSION_CHECK_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function showTab() {
  visibility = "visible";
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe("NewVersionNotice", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pathname = "/clients";
    visibility = "visible";
    serverBuild = "build-1";
    fetchMock.mockClear();
    reload.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stays hidden while the server runs the same version", async () => {
    renderNotice();
    await tick();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/version", { cache: "no-store" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers a refresh once the server runs a newer version, and reloads on the button", async () => {
    renderNotice();
    serverBuild = "build-2";
    await tick();
    expect(screen.getByText("A new version of the CRM is available")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("checks when the app comes back to the screen, as when a Mini App is reopened", async () => {
    renderNotice();
    visibility = "hidden";
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    serverBuild = "build-2";
    await showTab();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  it("loads the next page from the new version on its own", async () => {
    const { rerender } = renderNotice();
    serverBuild = "build-2";
    await tick();
    expect(reload).not.toHaveBeenCalled();
    pathname = "/elevators";
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <NewVersionNotice build="build-1" />
      </NextIntlClientProvider>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("still offers a refresh after a live refresh re-rendered the layout with the new id", async () => {
    const { rerender } = renderNotice("build-1");
    serverBuild = "build-2";
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <NewVersionNotice build="build-2" />
      </NextIntlClientProvider>,
    );
    await tick();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  it("ignores a failed check, as while the new version starts", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    renderNotice();
    await tick();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does nothing when the page has no build id", async () => {
    renderNotice(null);
    await tick();
    await showTab();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
