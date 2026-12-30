import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { forgetPush, syncPush, thisDeviceId } from "./push-browser";
import { PushDevices } from "./push-devices";
import { PushOffer } from "./push-offer";

const actions = vi.hoisted(() => ({
  savePushDeviceAction: vi.fn(),
  syncPushDeviceAction: vi.fn(),
  removePushDeviceAction: vi.fn(),
  sendTestPushAction: vi.fn(),
}));
vi.mock("../actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const KEY = "BAEC";
const ID = "0190f3a0-0000-7000-8000-000000000001";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";

function subscription(keyBytes = [4, 1, 2]) {
  return {
    endpoint: "https://push.example/abc",
    options: { applicationServerKey: new Uint8Array(keyBytes).buffer },
    toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}
type Sub = ReturnType<typeof subscription>;

/** A browser with push; `existing` is the subscription it already has. */
function browser({
  permission = "default" as NotificationPermission,
  answer = "granted" as NotificationPermission,
  existing = null as Sub | null,
  ua = "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36",
} = {}) {
  const made = subscription();
  const pushManager = {
    getSubscription: vi.fn().mockResolvedValue(existing),
    subscribe: vi.fn().mockResolvedValue(made),
  };
  const registration = { pushManager };
  const note = { permission, requestPermission: vi.fn() };
  note.requestPermission.mockImplementation(async () => (note.permission = answer));
  vi.stubGlobal("Notification", note);
  vi.stubGlobal("PushManager", class {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      register: vi.fn().mockResolvedValue(registration),
      ready: Promise.resolve(registration),
      getRegistration: vi.fn().mockResolvedValue(registration),
    },
  });
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
  return { pushManager, note, made };
}

function noPush(ua: string) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
}

const offer = () =>
  renderWithIntl(
    <ToastProvider>
      <PushOffer publicKey={KEY} />
    </ToastProvider>,
  );
const devices = (
  list = [{ id: ID, browser: "Chrome", os: "Windows", createdAt: "2026-12-30T08:00:00Z" }],
) =>
  renderWithIntl(
    <ToastProvider>
      <PushDevices publicKey={KEY} devices={list} />
    </ToastProvider>,
  );

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  for (const action of Object.values(actions)) action.mockReset();
  actions.savePushDeviceAction.mockResolvedValue({ ok: true, data: { deviceId: ID } });
  actions.removePushDeviceAction.mockResolvedValue({ ok: true, data: null });
  actions.sendTestPushAction.mockResolvedValue({ ok: true, data: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

describe("PushOffer (ADR-119)", () => {
  it("asks, and turns pushes on only after the click", async () => {
    const { note, pushManager } = browser();
    offer();
    expect(screen.getByText("Turn on notifications on this computer?")).toBeInTheDocument();
    expect(note.requestPermission).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Turn On" }));
    await waitFor(() => expect(screen.queryByTestId("push-offer")).not.toBeInTheDocument());
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array([4, 1, 2]),
    });
    expect(actions.savePushDeviceAction).toHaveBeenCalledWith({
      endpoint: "https://push.example/abc",
      p256dh: "p",
      auth: "a",
      locale: "en",
    });
    expect(thisDeviceId()).toBe(ID);
  });

  it("stays hidden for 30 days after Not Now", async () => {
    browser();
    offer();
    await userEvent.click(screen.getByRole("button", { name: "Not Now" }));
    expect(screen.queryByTestId("push-offer")).not.toBeInTheDocument();
    cleanup();
    offer();
    expect(screen.queryByTestId("push-offer")).not.toBeInTheDocument();
    cleanup();
    vi.spyOn(Date, "now").mockReturnValue(new Date().getTime() + 31 * 24 * 3600 * 1000);
    offer();
    expect(screen.getByTestId("push-offer")).toBeInTheDocument();
  });

  it("says so when the browser's push service can't be reached", async () => {
    const { pushManager } = browser();
    pushManager.subscribe.mockRejectedValue(new Error("push service error"));
    offer();
    await userEvent.click(screen.getByRole("button", { name: "Turn On" }));
    // The toast and its live region.
    expect(
      (await screen.findAllByText("Notifications could not be turned on")).length,
    ).toBeGreaterThan(0);
    expect(thisDeviceId()).toBeNull();
    expect(screen.getByTestId("push-offer")).toBeInTheDocument();
  });

  it("shows the Home Screen steps in Safari on an iPhone", () => {
    noPush(IPHONE);
    offer();
    expect(screen.getByText("Notifications on iPhone")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
  });

  it("shows no steps in the iPhone app itself when its iOS is too old", () => {
    noPush(IPHONE);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    offer();
    expect(screen.queryByTestId("push-offer")).not.toBeInTheDocument();
  });

  it.each([
    ["blocked", () => void browser({ permission: "denied" })],
    ["not supported", () => noPush("Mozilla/5.0 (Windows NT 10.0) Old/1.0")],
    [
      "inside Telegram",
      () => {
        browser();
        window.sessionStorage.setItem("lift.telegram", "1");
      },
    ],
    [
      "already on",
      () => {
        browser({ permission: "granted" });
        window.localStorage.setItem("lift.push.device", ID);
      },
    ],
  ])("is not shown: %s", (_name, arrange) => {
    arrange();
    offer();
    expect(screen.queryByTestId("push-offer")).not.toBeInTheDocument();
  });

  it("is not shown without keys on the server", () => {
    browser();
    renderWithIntl(<PushOffer publicKey={null} />);
    expect(screen.queryByTestId("push-offer")).not.toBeInTheDocument();
  });
});

describe("PushDevices (ADR-119)", () => {
  it("marks this device, sends it a test and turns it off here too", async () => {
    const existing = subscription();
    browser({ permission: "granted", existing });
    window.localStorage.setItem("lift.push.device", ID);
    devices();
    expect(screen.getByText("Chrome, Windows")).toBeInTheDocument();
    expect(screen.getByText("This device")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send a Test" }));
    expect(actions.sendTestPushAction).toHaveBeenCalledWith({ deviceId: ID });
    await userEvent.click(await screen.findByRole("button", { name: "Turn Off Chrome, Windows" }));
    await waitFor(() => expect(existing.unsubscribe).toHaveBeenCalled());
    expect(actions.removePushDeviceAction).toHaveBeenCalledWith({ deviceId: ID });
    expect(thisDeviceId()).toBeNull();
  });

  it("offers to turn on here when only another device has pushes", async () => {
    browser();
    devices();
    expect(screen.queryByText("This device")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send a Test" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Turn On on This Device" }));
    await waitFor(() => expect(thisDeviceId()).toBe(ID));
  });

  it("explains a blocked browser", () => {
    browser({ permission: "denied" });
    devices([]);
    expect(screen.getByText("Notifications are blocked in this browser")).toBeInTheDocument();
    expect(screen.getByText("No device gets notifications yet.")).toBeInTheDocument();
  });

  it("explains a browser without push", () => {
    noPush("Mozilla/5.0 (Windows NT 10.0) Old/1.0");
    devices([]);
    expect(screen.getByText(/can't show notifications/)).toBeInTheDocument();
  });
});

describe("syncPush and forgetPush (ADR-119)", () => {
  it("does nothing in a browser that never turned pushes on", async () => {
    browser({ permission: "granted" });
    await syncPush(KEY, "en");
    expect(actions.syncPushDeviceAction).not.toHaveBeenCalled();
  });

  it("subscribes again when the server's key was replaced", async () => {
    const old = subscription([9, 9, 9]);
    const { pushManager } = browser({ permission: "granted", existing: old });
    window.localStorage.setItem("lift.push.device", ID);
    actions.syncPushDeviceAction.mockResolvedValue({ ok: true, data: { deviceId: "new" } });
    await syncPush(KEY, "en");
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(pushManager.subscribe).toHaveBeenCalled();
    expect(thisDeviceId()).toBe("new");
  });

  it("forgets the device when it was turned off elsewhere, but not on an error", async () => {
    const existing = subscription();
    browser({ permission: "granted", existing });
    window.localStorage.setItem("lift.push.device", ID);
    actions.syncPushDeviceAction.mockResolvedValueOnce({ ok: false, problem: { code: "x" } });
    await syncPush(KEY, "en");
    expect(thisDeviceId()).toBe(ID);
    actions.syncPushDeviceAction.mockResolvedValueOnce({ ok: true, data: null });
    await syncPush(KEY, "en");
    expect(thisDeviceId()).toBeNull();
    expect(existing.unsubscribe).toHaveBeenCalled();
  });

  it("never holds up signing out", async () => {
    browser({ permission: "granted" });
    window.localStorage.setItem("lift.push.device", ID);
    vi.spyOn(navigator.serviceWorker, "getRegistration").mockRejectedValue(new Error("gone"));
    await expect(forgetPush()).resolves.toBeUndefined();
    expect(thisDeviceId()).toBeNull();
  });
});
