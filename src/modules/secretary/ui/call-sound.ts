/** Where her voice sounds on a phone: at the ear, like an ordinary call, or aloud. */
export type Side = "earpiece" | "speaker";

/**
 * How this phone switches between the two. Safari on iPhone lists them as
 * outputs. Chrome on Android lists no outputs: the microphone chosen for the
 * call decides which of the two plays.
 */
export interface Sides extends Record<Side, string> {
  by: "output" | "input";
}

interface Device {
  deviceId: string;
  kind: string;
  label: string;
}

/** The names come from the phone, on iPhone in its own language. */
const EARPIECE = /receiver|earpiece|при[её]мник|разговорн|receptor|casc/iu;
const SPEAKER = /speaker|динамик|громк|difuzor/iu;
/** Not devices of their own, but whichever one is in use. */
const ALIASES = ["", "default", "communications"];

/**
 * An iPhone names its outputs in its own language, so the names only help. It
 * puts the one in use first, also under the "default" alias, and during a call
 * that is the loudspeaker, unless headphones are on: those then take the ear's
 * place.
 */
function iphoneSides(devices: readonly Device[]): Sides | null {
  const outputs = devices.filter((d) => d.kind === "audiooutput");
  const own = outputs.filter((d) => !ALIASES.includes(d.deviceId));
  if (own.length < 2) return null;
  const inUse = outputInUse(devices);
  const ear = own.find((d) => EARPIECE.test(d.label));
  const isLoud = (d: Device) => d !== ear && SPEAKER.test(d.label);
  const loud = inUse && isLoud(inUse) ? inUse : own.find(isLoud);
  // A second microphone is a headset's: then one of two outputs may be the headset.
  const headset = devices.filter((d) => d.kind === "audioinput").length > 1;
  if (own.length === 2 && headset && !(ear && loud)) return null;
  if (own.length === 2) {
    const speaker =
      loud ?? own.find((d) => d !== ear && d === inUse) ?? own.find((d) => d !== ear)!;
    const earpiece = own.find((d) => d !== speaker)!;
    return { by: "output", earpiece: earpiece.deviceId, speaker: speaker.deviceId };
  }
  if (!inUse || !loud) return null;
  const near = inUse === loud ? ear : inUse;
  return near ? { by: "output", earpiece: near.deviceId, speaker: loud.deviceId } : null;
}

/**
 * The phone's own earpiece and loudspeaker, or null: a computer, a browser that
 * doesn't tell them apart, or headphones, which the phone already plays to.
 */
export function findSides(devices: readonly Device[], iphone = false): Sides | null {
  const onIphone = iphone ? iphoneSides(devices) : null;
  if (onIphone) return onIphone;
  for (const [kind, by] of [
    ["audiooutput", "output"],
    ["audioinput", "input"],
  ] as const) {
    const own = devices.filter((d) => d.kind === kind && !ALIASES.includes(d.deviceId));
    const earpiece = own.find((d) => EARPIECE.test(d.label));
    const speaker = own.find((d) => d !== earpiece && SPEAKER.test(d.label));
    if (own.length === 2 && earpiece && speaker) {
      return { by, earpiece: earpiece.deviceId, speaker: speaker.deviceId };
    }
  }
  return null;
}

/** For our log, counts only: the names can be personal ("Ana's AirPods"). Null on a computer. */
function untold(devices: readonly Device[]): string | null {
  if (!/iPhone|Android/.test(navigator.userAgent)) return null;
  const labels = (kind: string) => devices.filter((d) => d.kind === kind).map((d) => d.label);
  const [outputs, inputs] = [labels("audiooutput"), labels("audioinput")];
  const known = (name: RegExp) => [...outputs, ...inputs].filter((l) => name.test(l)).length;
  return `sound: no ear and loudspeaker pair, ${outputs.length} outputs, ${inputs.length} inputs, ${known(EARPIECE)} ear, ${known(SPEAKER)} loud, ${navigator.language}`;
}

const isIphone = () => /iPhone/.test(navigator.userAgent);

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** LiveKit, inside the provider's client, keeps a silent element of its own on iPhone. */
const SILENT_ID = "livekit-dummy-audio-el";
const herElement = (ours: HTMLAudioElement | null) =>
  [...document.querySelectorAll("audio")].findLast(
    (a) => a !== ours && a.id !== SILENT_ID && a.srcObject instanceof MediaStream,
  );

/** The output an iPhone plays to now, which it also lists under the "default" alias. */
function outputInUse(devices: readonly Device[]): Device | undefined {
  const outputs = devices.filter((d) => d.kind === "audiooutput");
  const alias = outputs.find((d) => d.deviceId === "default");
  return outputs.find(
    (d) =>
      alias && !ALIASES.includes(d.deviceId) && d.label && alias.label.endsWith(` - ${d.label}`),
  );
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** How long the page's own sound may take to start. */
const START_MS = 1_000;
/** An iPhone needs a moment to move the sound and list it. */
const SETTLE_MS = 700;

/** The part of the provider's line that changes the microphone. */
export interface SoundLine {
  changeInputDevice?: (device: { inputDeviceId: string }) => Promise<void>;
}

/**
 * The sound of one call. Safari lets a page choose the output only within the
 * tap that asks for it, so on iPhone her voice plays through our own element,
 * pointed at the earpiece while the tap that started the call still counts.
 * Safari also ignores the choice, without an error, for sound that comes
 * straight from a call (WebKit bug 320087), so it passes through Web Audio.
 */
export class CallSound {
  private sides: Sides | null = null;
  private player: HTMLAudioElement | null = null;
  private current: Side | null = null;
  private context: AudioContext | null = null;
  private closed = false;
  private taking: Promise<unknown> = Promise.resolve();
  /** Held, or the browser may collect it and her voice with it. */
  private source: MediaStreamAudioSourceNode | null = null;

  /** Null when there is nothing to switch. */
  get side(): Side | null {
    return this.current;
  }

  /** The microphone the call starts with; undefined leaves it to the browser. */
  get inputDeviceId(): string | undefined {
    return this.sides?.by === "input" && this.current ? this.sides[this.current] : undefined;
  }

  /**
   * Right after the microphone is allowed: only then are the devices named.
   * Answers with what kept the call from the ear, for our log.
   */
  async prepare(): Promise<string | null> {
    let devices: MediaDeviceInfo[];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch (error) {
      return `sound: ${wordsOf(error)}`;
    }
    this.sides = findSides(devices, isIphone());
    if (!this.sides) return untold(devices);
    if (this.sides.by === "input") {
      this.current = "earpiece";
      return null;
    }
    this.player = new Audio();
    try {
      await this.player.setSinkId(this.sides.earpiece);
      this.current = "earpiece";
      return null;
    } catch (error) {
      // The tap no longer counts: the call starts aloud, and the button switches it.
      this.current = "speaker";
      return `sound: ${wordsOf(error)}`;
    }
  }

  /**
   * Her voice has started: on iPhone it moves from the provider's element to
   * ours. Answers like `prepare`.
   */
  take(): Promise<string | null> {
    // The line tells of her sound again after a reconnect: one at a time, the last one stays.
    const taken = this.taking.then(() => this.takeOver());
    this.taking = taken.catch(() => undefined);
    return taken;
  }

  private async takeOver(): Promise<string | null> {
    if (!this.sides) await this.lookAgain();
    if (this.closed) return null;
    const { player } = this;
    const theirs = player && herElement(player);
    if (!player || !theirs) return null;
    try {
      await this.play(await this.throughWebAudio(theirs.srcObject as MediaStream));
    } catch (error) {
      if (this.closed) return null;
      // Better aloud than silent: the provider's element stays, and the button moves that one.
      player.srcObject = null;
      this.closeContext();
      if (this.player === player) this.player = theirs;
      this.current = "speaker";
      return `sound: ${wordsOf(error)}`;
    }
    theirs.muted = true;
    // The provider's client turns its own element on again when the page comes back to the front.
    theirs.addEventListener("volumechange", () => {
      if (theirs.muted || this.player !== player) return;
      theirs.muted = true;
      void this.context?.resume().catch(() => undefined);
      void player.play().catch(() => undefined);
    });
    return null;
  }

  /**
   * An iPhone may list its outputs only once the call has sound. It is aloud by
   * then, and the button moves it.
   */
  private async lookAgain(): Promise<void> {
    if (!isIphone()) return;
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const sides = findSides(devices, true);
    if (!sides || this.closed) return;
    this.sides = sides;
    this.player = new Audio();
    this.current = "speaker";
  }

  /**
   * For our log: whether an iPhone really plays where it was asked to. It
   * answers "done" either way. Null elsewhere.
   */
  async check(): Promise<string | null> {
    const { sides, current } = this;
    if (sides?.by !== "output" || !current) return null;
    await pause(SETTLE_MS);
    // Hung up or switched again meanwhile: the answer would be about something else.
    if (this.closed || this.current !== current) return null;
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const id = outputInUse(devices)?.deviceId;
    const plays = id === sides.earpiece ? "earpiece" : id === sides.speaker ? "speaker" : "unknown";
    return `sound: asked ${current}, plays ${plays}, web audio ${this.context?.state ?? "off"}`;
  }

  /** Call it straight from the tap. */
  async switchTo(side: Side, line: SoundLine): Promise<void> {
    const { sides, player } = this;
    if (!sides) return;
    if (sides.by === "input") {
      await line.changeInputDevice?.({ inputDeviceId: sides[side] });
    } else if (player) {
      void this.context?.resume().catch(() => undefined);
      await player.setSinkId(sides[side]);
      // Some versions of Safari keep the old output until the sound starts anew.
      if (player.srcObject instanceof MediaStream) await this.play(player.srcObject);
    }
    this.current = side;
  }

  close(): void {
    this.closed = true;
    this.closeContext();
    if (!this.player) return;
    this.player.srcObject = null;
    this.player = null;
  }

  private closeContext(): void {
    this.source?.disconnect();
    this.source = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }

  /** The same sound, but made by the page. Throws when the browser won't start it. */
  private async throughWebAudio(stream: MediaStream): Promise<MediaStream> {
    this.closeContext();
    const context = new AudioContext();
    this.context = context;
    const out = context.createMediaStreamDestination();
    this.source = context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    this.source.connect(out);
    if (context.state !== "running") await Promise.race([context.resume(), pause(START_MS)]);
    // "running" may have come while we waited, which the compiler can't know.
    const state: AudioContextState = context.state;
    if (state !== "running") throw new Error(`web audio ${state}`);
    // An ordinary phone call stops it; it goes on when that call is over.
    context.addEventListener("statechange", () => {
      if (this.context !== context) return;
      // Our element may have been stopped with it.
      if (context.state === "running") void this.player?.play().catch(() => undefined);
      else void context.resume().catch(() => undefined);
    });
    return out.stream;
  }

  /** A page that is recording may play without a tap. */
  private async play(stream: MediaStream): Promise<void> {
    if (!this.player) return;
    this.player.srcObject = new MediaStream(stream.getAudioTracks());
    await this.player.play();
  }
}
