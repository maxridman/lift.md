import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { CallView } from "../service/calls";
import type { CallActions } from "./call-line";
import { CallPanel } from "./call-panel";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
const startSession = vi.hoisted(() => vi.fn());
vi.mock("@elevenlabs/client", () => ({ Conversation: { startSession } }));

const ID = "019b0000-0000-7000-8000-000000000001";
const view = (over: Partial<CallView> = {}): CallView => ({
  id: ID,
  status: "requested",
  failure: null,
  locale: "en",
  secretary: "Vira",
  links: [],
  ...over,
});
const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const refusal = (code: string) =>
  Promise.resolve({
    ok: false as const,
    problem: { type: "about:blank", title: code, status: 409, code, requestId: "r" },
  });

/** What the app gives the provider's client, so a test can speak for it. */
interface Given {
  conversationToken: string;
  overrides: { agent: { firstMessage: string } };
  onConnect: () => void;
  onModeChange: (m: { mode: "speaking" | "listening" }) => void;
  onMessage: (m: { message: string; role: "user" | "agent"; event_id: number }) => void;
  onDisconnect: (d: { reason: "error" | "agent" | "user"; message?: string }) => void;
  onError: (message: string) => void;
  onDebug: (event: { type: string }) => void;
}
const line = {
  endSession: vi.fn(() => Promise.resolve()),
  setMicMuted: vi.fn(),
  changeInputDevice: vi.fn(() => Promise.resolve()),
};
const track = { stop: vi.fn() };
const given = () => startSession.mock.calls.at(-1)![0] as Given;

function setup(
  options: { looks?: CallView; request?: CallActions["request"]; greeting?: string } = {},
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json(options.looks ?? view({ status: "ready" })))),
  );
  const actions = {
    request: vi.fn<CallActions["request"]>(options.request ?? (() => ok(view()))),
    join: vi.fn<CallActions["join"]>(() =>
      ok({ token: "one-time-pass", greeting: options.greeting ?? "Hello, Ana!" }),
    ),
    hangUp: vi.fn<CallActions["hangUp"]>(() => ok(null)),
  };
  const onClose = vi.fn();
  const { unmount } = renderWithIntl(
    <ToastProvider>
      <CallPanel actions={actions} onClose={onClose} />
    </ToastProvider>,
  );
  return { actions, onClose, unmount };
}
const microphone = (getUserMedia: () => Promise<unknown>, devices: unknown[] = []) =>
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia, enumerateDevices: () => Promise.resolve(devices) },
  });
const status = () => screen.getByTestId("call-status").textContent;
async function answered(options?: Parameters<typeof setup>[0]) {
  const made = setup(options);
  await waitFor(() => expect(startSession).toHaveBeenCalled());
  given().onConnect();
  await waitFor(() => expect(status()).toBe("Listening"));
  return made;
}

const ANDROID = [
  { kind: "audioinput", deviceId: "s", label: "Speakerphone" },
  { kind: "audioinput", deviceId: "e", label: "Headset earpiece" },
];
const IPHONE = [
  { kind: "audiooutput", deviceId: "r", label: "Receiver" },
  { kind: "audiooutput", deviceId: "s", label: "Speaker" },
];
const allowed = () => Promise.resolve({ getTracks: () => [track] });

describe("CallPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    startSession.mockImplementation(() => Promise.resolve(line));
    microphone(() => Promise.resolve({ getTracks: () => [track] }));
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("calls by itself, joins with the one-time pass and her first words", async () => {
    const { actions } = await answered();
    expect(given()).toMatchObject({
      conversationToken: "one-time-pass",
      overrides: { agent: { firstMessage: "Hello, Ana!" } },
    });
    expect(actions.request).toHaveBeenCalledTimes(1);
    expect(actions.join).toHaveBeenCalledWith({ callId: ID });
    expect(screen.getByText("Vira")).toBeInTheDocument();
    // The first microphone capture was only to ask for the permission.
    expect(track.stop).toHaveBeenCalled();
  });

  it("asks for no line without a microphone, and calls again when asked", async () => {
    microphone(() => Promise.reject(new Error("denied")));
    const { actions } = setup();
    expect(await screen.findByText(/microphone is not available/)).toBeInTheDocument();
    expect(actions.request).not.toHaveBeenCalled();
    microphone(() => Promise.resolve({ getTracks: () => [track] }));
    await userEvent.click(screen.getByRole("button", { name: "Call Again" }));
    await waitFor(() => expect(actions.request).toHaveBeenCalledTimes(1));
  });

  it("says why there is no line", async () => {
    setup({ looks: view({ status: "failed", failure: "budget" }) });
    expect(await screen.findByText(/budget for calls is spent/)).toBeInTheDocument();
    expect(startSession).not.toHaveBeenCalled();
  });

  it("shows the server's refusal", async () => {
    setup({ request: () => refusal("secretary_daily_limit") });
    // The toast says it twice: on the screen and to a screen reader.
    expect(await screen.findAllByText(/today's number of calls/)).not.toHaveLength(0);
    expect(status()).toBe("Call ended");
  });

  it("writes what is said, a corrected line once, and shows who speaks", async () => {
    await answered();
    given().onMessage({ role: "user", message: "Has Alfa", event_id: 1 });
    given().onMessage({ role: "user", message: "Has Alfa paid?", event_id: 1 });
    given().onMessage({ role: "agent", message: "Yes, on Monday.", event_id: 1 });
    given().onModeChange({ mode: "speaking" });
    expect(await screen.findByText("Has Alfa paid?")).toBeInTheDocument();
    expect(screen.queryByText("Has Alfa")).toBeNull();
    expect(screen.getByText("Yes, on Monday.")).toBeInTheDocument();
    expect(status()).toBe("Speaking");
  });

  it("links the records she opened and folds into a bar on a phone", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const links: CallView["links"] = [{ kind: "client", id: ID, label: "Alfa SRL" }];
    const { actions } = await answered({ looks: view({ status: "ready", links }) });
    const link = await screen.findByRole("link", { name: "Alfa SRL" });
    expect(link.getAttribute("href")).toContain(`/register/clients/${ID}`);
    await userEvent.click(link);
    await userEvent.click(screen.getByTestId("call-bar"));
    expect(screen.getByTestId("call-panel")).toBeInTheDocument();
    expect(actions.hangUp).not.toHaveBeenCalled();
  });

  it("mutes the microphone and hangs up", async () => {
    const { actions } = await answered();
    await waitFor(() => expect(actions.join).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(line.setMicMuted).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole("button", { name: "Hang Up" }));
    expect(line.endSession).toHaveBeenCalledTimes(1);
    expect(actions.hangUp).toHaveBeenCalledWith({ callId: ID });
    expect(status()).toBe("Call ended");
  });

  it("starts at the ear on a phone and switches to the loudspeaker and back", async () => {
    microphone(allowed, ANDROID);
    await answered();
    expect(given()).toMatchObject({ inputDeviceId: "e" });
    line.changeInputDevice.mockRejectedValueOnce(new Error("busy"));
    await userEvent.click(screen.getByRole("button", { name: "Speaker" }));
    // Refused: the sound and the button stay.
    await userEvent.click(screen.getByRole("button", { name: "Speaker" }));
    expect(line.changeInputDevice).toHaveBeenLastCalledWith({ inputDeviceId: "s" });
    await userEvent.click(await screen.findByRole("button", { name: "To My Ear" }));
    expect(line.changeInputDevice).toHaveBeenLastCalledWith({ inputDeviceId: "e" });
  });

  it("moves the sound once at a time, and holds Mute meanwhile", async () => {
    let moved: () => void = () => undefined;
    line.changeInputDevice.mockImplementationOnce(() => new Promise<void>((d) => (moved = d)));
    microphone(allowed, ANDROID);
    await answered();
    await userEvent.dblClick(screen.getByRole("button", { name: "Speaker" }));
    expect(line.changeInputDevice).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Mute" })).toBeDisabled();
    moved();
    await waitFor(() => expect(screen.getByRole("button", { name: "Mute" })).toBeEnabled());
  });

  it("takes her voice to the ear on an iPhone as soon as it starts", async () => {
    const setSinkId = vi.fn(() => Promise.resolve());
    const play = vi.fn(() => Promise.resolve());
    class Stream {
      getAudioTracks = () => [];
    }
    vi.stubGlobal("MediaStream", Stream);
    vi.stubGlobal(
      "AudioContext",
      class extends EventTarget {
        state = "running";
        createMediaStreamDestination = () => ({ stream: new Stream() });
        createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
        close = () => Promise.resolve();
      },
    );
    vi.stubGlobal("Audio", function Player() {
      return Object.assign(document.createElement("audio"), { setSinkId, play, srcObject: null });
    });
    microphone(allowed, IPHONE);
    await answered();
    const theirs = Object.assign(document.createElement("audio"), { srcObject: new Stream() });
    document.body.append(theirs);
    given().onDebug({ type: "audio_element_ready" });
    await waitFor(() => expect(theirs.muted).toBe(true));
    expect(setSinkId).toHaveBeenCalledWith("r");
    theirs.remove();
  });

  it("shows no switch on a computer", async () => {
    await answered();
    expect(screen.queryByRole("button", { name: "Speaker" })).toBeNull();
    expect(given()).not.toHaveProperty("inputDeviceId");
  });

  it("hangs up when the window closes, also while the line is still connecting", async () => {
    let connected: (l: typeof line) => void = () => undefined;
    startSession.mockImplementation(() => new Promise((done) => (connected = done)));
    const { actions, unmount } = setup();
    await waitFor(() => expect(startSession).toHaveBeenCalled());
    unmount();
    expect(actions.hangUp).toHaveBeenCalledWith({ callId: ID });
    connected(line);
    await waitFor(() => expect(line.endSession).toHaveBeenCalled());
  });

  it("sends no first words when the engine may not greet", async () => {
    setup({ greeting: "" });
    await waitFor(() => expect(startSession).toHaveBeenCalled());
    expect(given()).not.toHaveProperty("overrides");
  });

  it("tells a lost connection from an ended call", async () => {
    await answered();
    given().onDisconnect({ reason: "error" });
    expect(await screen.findByText(/connection was lost/)).toBeInTheDocument();
  });

  it("says so when the provider drops the call after her greeting, and tells the server why", async () => {
    const { actions } = await answered();
    given().onMessage({ message: "Hello, Max", role: "agent", event_id: 1 });
    given().onError("Server error: quota exceeded");
    given().onDisconnect({ reason: "agent" });
    expect(await screen.findByText(/connection was lost/)).toBeInTheDocument();
    expect(actions.hangUp).toHaveBeenCalledWith({
      callId: ID,
      problem: "Server error: quota exceeded; ended by the provider",
    });
  });

  it("tells the server why the line never opened", async () => {
    startSession.mockImplementation(() => Promise.reject(new Error("could not connect")));
    const { actions } = setup();
    expect(await screen.findByText(/connection was lost/)).toBeInTheDocument();
    expect(actions.hangUp).toHaveBeenCalledWith({ callId: ID, problem: "could not connect" });
  });

  it("is an ordinary end when she hangs up after talking", async () => {
    const { actions } = await answered();
    given().onMessage({ role: "agent", message: "Goodbye.", event_id: 1 });
    given().onMessage({ message: "Bye", role: "user", event_id: 90 });
    given().onDisconnect({ reason: "agent" });
    await waitFor(() => expect(status()).toBe("Call ended"));
    expect(screen.queryByText(/connection was lost/)).toBeNull();
    expect(actions.hangUp).toHaveBeenCalledWith({ callId: ID });
  });
});
