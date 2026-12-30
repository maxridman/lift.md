import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CallSound, findSides } from "./call-sound";

const out = (deviceId: string, label: string) => ({ deviceId, label, kind: "audiooutput" });
const mic = (deviceId: string, label: string) => ({ deviceId, label, kind: "audioinput" });
const IPHONE = [mic("m", "iPhone Microphone"), out("r", "Receiver"), out("s", "Speaker")];
const ANDROID = [
  mic("default", "Default"),
  mic("s", "Speakerphone"),
  mic("e", "Headset earpiece"),
  out("default", "Default"),
];

describe("findSides", () => {
  it("tells the ear from the loudspeaker on an iPhone, in its language", () => {
    const sides = { by: "output", earpiece: "r", speaker: "s" };
    expect(findSides(IPHONE)).toEqual(sides);
    expect(findSides([out("s", "Динамик"), out("r", "Приёмник")])).toEqual(sides);
    expect(findSides([out("s", "Динамик"), out("r", "Разговорный динамик")])).toEqual(sides);
    expect(findSides([out("r", "Receptor"), out("s", "Difuzor")])).toEqual(sides);
  });

  it("uses the microphones on Android", () => {
    expect(findSides(ANDROID)).toEqual({ by: "input", earpiece: "e", speaker: "s" });
  });

  it("leaves headphones and computers alone", () => {
    expect(findSides([...IPHONE, out("a", "AirPods")])).toBeNull();
    expect(findSides([...ANDROID, mic("b", "Bluetooth headset")])).toBeNull();
    expect(findSides([out("default", "Default"), out("x", "Speakers (Realtek)")])).toBeNull();
    expect(findSides([])).toBeNull();
  });
});

describe("CallSound", () => {
  const setSinkId = vi.fn<(id: string) => Promise<void>>();
  const play = vi.fn(() => Promise.resolve());
  class Stream {
    getAudioTracks = () => [];
  }
  const devices = (list: unknown) =>
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { enumerateDevices: () => Promise.resolve(list) },
    });
  const element = (id = "") => {
    const made = Object.assign(document.createElement("audio"), { id, srcObject: new Stream() });
    document.body.append(made);
    return Object.assign(made, { setSinkId, play });
  };
  const line = { changeInputDevice: vi.fn(() => Promise.resolve()) };

  beforeEach(() => {
    vi.clearAllMocks();
    setSinkId.mockResolvedValue();
    vi.stubGlobal("MediaStream", Stream);
    vi.stubGlobal("Audio", function Player() {
      const element = document.createElement("audio");
      return Object.assign(element, { setSinkId, play, srcObject: null });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it("starts at the ear on an iPhone and moves her voice to our element", async () => {
    devices(IPHONE);
    const sound = new CallSound();
    expect(await sound.prepare()).toBeNull();
    expect([sound.side, sound.inputDeviceId]).toEqual(["earpiece", undefined]);
    expect(setSinkId).toHaveBeenLastCalledWith("r");

    const theirs = element();
    const silent = element("livekit-dummy-audio-el");
    expect(await sound.take()).toBeNull();
    expect([theirs.muted, silent.muted]).toEqual([true, false]);
    expect(play).toHaveBeenCalledTimes(1);
    // The provider's client turns it on again when the phone is unlocked.
    theirs.muted = false;
    theirs.dispatchEvent(new Event("volumechange"));
    expect(theirs.muted).toBe(true);
    expect(play).toHaveBeenCalledTimes(2);

    await sound.switchTo("speaker", line);
    expect(setSinkId).toHaveBeenLastCalledWith("s");
    expect(play).toHaveBeenCalledTimes(3);
    expect(sound.side).toBe("speaker");
    expect(line.changeInputDevice).not.toHaveBeenCalled();
    sound.close();
  });

  it("starts aloud when Safari wants a new tap, and says why", async () => {
    devices(IPHONE);
    setSinkId.mockRejectedValueOnce(new Error("A user gesture is required"));
    const sound = new CallSound();
    expect(await sound.prepare()).toBe("sound: A user gesture is required");
    expect(sound.side).toBe("speaker");
    await sound.switchTo("earpiece", line);
    expect(sound.side).toBe("earpiece");
  });

  it("stays aloud, never silent, when our element may not play", async () => {
    devices(IPHONE);
    const sound = new CallSound();
    await sound.prepare();
    const theirs = element();
    play.mockRejectedValueOnce(new Error("not allowed"));
    expect(await sound.take()).toBe("sound: not allowed");
    expect([theirs.muted, sound.side]).toEqual([false, "speaker"]);
    await sound.switchTo("earpiece", line);
    expect(sound.side).toBe("earpiece");
  });

  it("goes on without a switch when the devices can't be listed", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { enumerateDevices: () => Promise.reject(new Error("no")) },
    });
    const sound = new CallSound();
    expect(await sound.prepare()).toBe("sound: no");
    expect(sound.side).toBeNull();
  });

  it("changes the microphone on Android", async () => {
    devices(ANDROID);
    const sound = new CallSound();
    await sound.prepare();
    expect([sound.side, sound.inputDeviceId]).toEqual(["earpiece", "e"]);
    await sound.switchTo("speaker", line);
    expect(line.changeInputDevice).toHaveBeenCalledWith({ inputDeviceId: "s" });
    expect(sound.side).toBe("speaker");
  });

  it("has nothing to switch on a computer", async () => {
    devices([out("default", "Default")]);
    const sound = new CallSound();
    expect(await sound.prepare()).toBeNull();
    expect([sound.side, sound.inputDeviceId]).toEqual([null, undefined]);
  });
});
