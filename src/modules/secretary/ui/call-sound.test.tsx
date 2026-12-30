import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CallSound, findSides } from "./call-sound";

const out = (deviceId: string, label: string) => ({ deviceId, label, kind: "audiooutput" });
const mic = (deviceId: string, label: string) => ({ deviceId, label, kind: "audioinput" });
const IPHONE = [mic("m", "iPhone Microphone"), out("r", "Receiver"), out("s", "Speaker")];
const IPHONE_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)";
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

  it("needs no names it knows on an iPhone: the loudspeaker is the one in use", () => {
    const sides = { by: "output", earpiece: "r", speaker: "s" };
    const inUse = (label: string) => out("default", `System default speaker - ${label}`);
    expect(findSides([inUse("B"), out("s", "B"), out("r", "A")], true)).toEqual(sides);
    expect(findSides([inUse("B"), out("r", "A"), out("s", "B")], true)).toEqual(sides);
    expect(findSides([out("s", "Speaker"), out("r", "A")], true)).toEqual(sides);
    expect(findSides([out("s", "B"), out("r", "Receiver")], true)).toEqual(sides);
    expect(findSides([inUse("B"), out("s", "B"), out("r", "A")])).toBeNull();
    expect(findSides([out("s", "Speaker")], true)).toBeNull();
  });

  it("moves between headphones and the loudspeaker on an iPhone", () => {
    const pods = out("a", "Pods");
    const inUse = (label: string) => out("default", `System default speaker - ${label}`);
    expect(findSides([inUse("Pods"), pods, ...IPHONE], true)).toMatchObject({
      earpiece: "a",
      speaker: "s",
    });
    expect(findSides([inUse("Speaker"), pods, ...IPHONE], true)).toMatchObject({ earpiece: "r" });
    expect(findSides([...IPHONE, pods], true)).toBeNull();
    const headset = [mic("m", "iPhone Microphone"), mic("p", "Pods")];
    expect(findSides([...headset, inUse("Pods"), pods, out("r", "Receiver")], true)).toBeNull();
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
  const streams: unknown[] = [];
  class Stream {
    constructor(tracks?: unknown[]) {
      if (tracks) streams.push(tracks);
    }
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
  /** Web Audio as far as we use it. */
  const context = { state: "running" as AudioContextState, starts: true, close: vi.fn() };
  const relayed = { getAudioTracks: () => ["relayed"] };
  const made: EventTarget[] = [];
  class Context extends EventTarget {
    constructor() {
      super();
      made.push(this);
    }
    get state() {
      return context.state;
    }
    createMediaStreamDestination = () => ({ stream: relayed });
    createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    resume = () => {
      if (context.starts) context.state = "running";
      return Promise.resolve();
    };
    close = () => {
      context.close();
      return Promise.resolve();
    };
  }
  const line = { changeInputDevice: vi.fn(() => Promise.resolve()) };

  beforeEach(() => {
    vi.clearAllMocks();
    setSinkId.mockResolvedValue();
    Object.assign(context, { state: "suspended", starts: true });
    vi.stubGlobal("AudioContext", Context);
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
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it("plays her voice through Web Audio, or leaves it aloud when that won't start", async () => {
    devices(IPHONE);
    const sound = new CallSound();
    await sound.prepare();
    const theirs = element();
    await sound.take();
    // What our element plays is the page's own sound, not the call's track.
    expect(streams.at(-1)).toEqual(["relayed"]);
    sound.close();

    Object.assign(context, { state: "suspended", starts: false });
    theirs.muted = false;
    const aloud = new CallSound();
    await aloud.prepare();
    expect(await aloud.take()).toBe("sound: web audio suspended");
    expect([theirs.muted, aloud.side]).toEqual([false, "speaker"]);
  });

  it("closes the old sound when the line comes back, and makes none after hanging up", async () => {
    devices(IPHONE);
    const sound = new CallSound();
    await sound.prepare();
    element();
    await Promise.all([sound.take(), sound.take()]);
    expect(context.close).toHaveBeenCalledTimes(1);
    // An ordinary call is over: the sound runs again, and so does our element.
    play.mockClear();
    context.state = "running";
    made.at(-1)!.dispatchEvent(new Event("statechange"));
    expect(play).toHaveBeenCalledTimes(1);
    sound.close();
    expect(context.close).toHaveBeenCalledTimes(2);

    const before = made.length;
    expect(await sound.take()).toBeNull();
    expect(await sound.check()).toBeNull();
    expect(made).toHaveLength(before);
  });

  it("notes where an iPhone really plays", async () => {
    const inUse = (label: string) => out("default", `System default speaker - ${label}`);
    devices([inUse("Speaker"), ...IPHONE]);
    const sound = new CallSound();
    expect(await sound.check()).toBeNull();
    await sound.prepare();
    expect(await sound.check()).toBe("sound: asked earpiece, plays speaker, web audio off");
    devices([inUse("Receiver"), ...IPHONE]);
    expect(await sound.check()).toBe("sound: asked earpiece, plays earpiece, web audio off");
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

  it("notes on a phone what it could not tell apart, without the names", async () => {
    vi.stubGlobal("navigator", {
      userAgent: IPHONE_AGENT,
      language: "ru-MD",
      mediaDevices: {
        enumerateDevices: () => Promise.resolve([...IPHONE, out("a", "Ana's Pods")]),
      },
    });
    const sound = new CallSound();
    expect(await sound.prepare()).toBe(
      "sound: no ear and loudspeaker pair, 3 outputs, 1 inputs, 1 ear, 1 loud, ru-MD",
    );
    expect(sound.side).toBeNull();
  });

  it("offers the switch when an iPhone lists its outputs only later", async () => {
    let list: unknown[] = [];
    vi.stubGlobal("navigator", {
      userAgent: IPHONE_AGENT,
      language: "ru",
      mediaDevices: { enumerateDevices: () => Promise.resolve(list) },
    });
    const sound = new CallSound();
    await sound.prepare();
    expect(sound.side).toBeNull();
    list = IPHONE;
    const theirs = element();
    expect(await sound.take()).toBeNull();
    expect([sound.side, theirs.muted]).toEqual(["speaker", true]);
    await sound.switchTo("earpiece", line);
    expect(setSinkId).toHaveBeenLastCalledWith("r");
    expect(sound.side).toBe("earpiece");
  });

  it("has nothing to switch on a computer", async () => {
    devices([out("default", "Default")]);
    const sound = new CallSound();
    expect(await sound.prepare()).toBeNull();
    expect([sound.side, sound.inputDeviceId]).toEqual([null, undefined]);
  });
});
