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
  const alias = outputs.find((d) => d.deviceId === "default");
  const inUse = alias && own.find((d) => d.label && alias.label.endsWith(` - ${d.label}`));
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

/** The part of the provider's line that changes the microphone. */
export interface SoundLine {
  changeInputDevice?: (device: { inputDeviceId: string }) => Promise<void>;
}

/**
 * The sound of one call. Safari lets a page choose the output only within the
 * tap that asks for it, so on iPhone her voice plays through our own element,
 * pointed at the earpiece while the tap that started the call still counts.
 */
export class CallSound {
  private sides: Sides | null = null;
  private player: HTMLAudioElement | null = null;
  private current: Side | null = null;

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
  async take(): Promise<string | null> {
    if (!this.sides) return this.lookAgain();
    const { player } = this;
    const theirs = player && herElement(player);
    if (!player || !theirs) return null;
    try {
      await this.play(theirs.srcObject as MediaStream);
    } catch (error) {
      // Better aloud than silent: the provider's element stays, and the button moves that one.
      player.srcObject = null;
      if (this.player === player) this.player = theirs;
      this.current = "speaker";
      return `sound: ${wordsOf(error)}`;
    }
    theirs.muted = true;
    // The provider's client turns its own element on again when the page comes back to the front.
    theirs.addEventListener("volumechange", () => {
      if (theirs.muted || this.player !== player) return;
      theirs.muted = true;
      void player.play().catch(() => undefined);
    });
    return null;
  }

  /**
   * An iPhone may list its outputs only once the call has sound. It is aloud by
   * then, and the button moves the provider's own element.
   */
  private async lookAgain(): Promise<null> {
    if (!isIphone()) return null;
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const sides = findSides(devices, true);
    const theirs = sides && herElement(null);
    if (!theirs) return null;
    this.sides = sides;
    this.player = theirs;
    this.current = "speaker";
    return null;
  }

  /** Call it straight from the tap. */
  async switchTo(side: Side, line: SoundLine): Promise<void> {
    const { sides, player } = this;
    if (!sides) return;
    if (sides.by === "input") {
      await line.changeInputDevice?.({ inputDeviceId: sides[side] });
    } else if (player) {
      await player.setSinkId(sides[side]);
      // Some versions of Safari keep the old output until the sound starts anew (WebKit bug 320087).
      if (player.srcObject instanceof MediaStream) await this.play(player.srcObject);
    }
    this.current = side;
  }

  close(): void {
    if (!this.player) return;
    this.player.srcObject = null;
    this.player = null;
  }

  /** A page that is recording may play without a tap. */
  private async play(stream: MediaStream): Promise<void> {
    if (!this.player) return;
    this.player.srcObject = new MediaStream(stream.getAudioTracks());
    await this.player.play();
  }
}
