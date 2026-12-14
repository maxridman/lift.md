import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { VoiceRecorder } from "./voice-recorder";

/** A MediaRecorder stand-in: jsdom has none. */
class FakeRecorder {
  static last: FakeRecorder | null = null;
  static isTypeSupported = (mime: string) => mime === "audio/webm;codecs=opus";
  state: "inactive" | "recording" = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(
    readonly stream: MediaStream,
    readonly options: { mimeType: string },
  ) {
    FakeRecorder.last = this;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["voice"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

const stopTrack = vi.fn();
const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] }));

beforeEach(() => {
  FakeRecorder.last = null;
  stopTrack.mockClear();
  getUserMedia.mockClear();
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("VoiceRecorder", () => {
  it("records, stops and hands over a voice file, freeing the microphone", async () => {
    const onFile = vi.fn();
    renderWithIntl(<VoiceRecorder onFile={onFile} />);
    await userEvent.click(await screen.findByRole("button", { name: "Voice note" }));
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(FakeRecorder.last?.options.mimeType).toBe("audio/webm;codecs=opus");
    expect(screen.getByRole("status")).toHaveTextContent("0:00");

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(onFile).toHaveBeenCalledTimes(1));
    const file = onFile.mock.calls[0]![0] as File;
    expect(file.name).toMatch(/^voice-\d{8}-\d{6}\.webm$/);
    expect(file.type).toBe("audio/webm");
    expect(stopTrack).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Voice note" })).toBeInTheDocument();
  });

  it("drops a discarded recording", async () => {
    const onFile = vi.fn();
    renderWithIntl(<VoiceRecorder onFile={onFile} />);
    await userEvent.click(await screen.findByRole("button", { name: "Voice note" }));
    await userEvent.click(screen.getByRole("button", { name: "Discard the recording" }));
    expect(onFile).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });

  it("says so when the microphone is refused", async () => {
    getUserMedia.mockRejectedValueOnce(new Error("NotAllowedError"));
    renderWithIntl(<VoiceRecorder onFile={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Voice note" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("frees the microphone when the form closes while permission is pending", async () => {
    let grant: (s: unknown) => void = () => {};
    getUserMedia.mockImplementationOnce(() => new Promise((resolve) => (grant = resolve)) as never);
    const onFile = vi.fn();
    const { unmount } = renderWithIntl(<VoiceRecorder onFile={onFile} />);
    await userEvent.click(await screen.findByRole("button", { name: "Voice note" }));
    unmount();
    await act(async () => grant({ getTracks: () => [{ stop: stopTrack }] }));
    expect(stopTrack).toHaveBeenCalled();
    expect(FakeRecorder.last).toBeNull();
    expect(onFile).not.toHaveBeenCalled();
  });

  it("is hidden where the browser can't record", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    renderWithIntl(<VoiceRecorder onFile={vi.fn()} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(screen.queryByRole("button", { name: "Voice note" })).not.toBeInTheDocument();
  });
});
