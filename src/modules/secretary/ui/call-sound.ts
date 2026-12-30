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
 * The phone's own earpiece and loudspeaker, or null: a computer, a browser that
 * doesn't tell them apart, or headphones, which the phone already plays to.
 */
export function findSides(devices: readonly Device[]): Sides | null {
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

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** LiveKit, inside the provider's client, keeps a silent element of its own on iPhone. */
const SILENT_ID = "livekit-dummy-audio-el";
const herElement = (ours: HTMLAudioElement) =>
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
    try {
      this.sides = findSides(await navigator.mediaDevices.enumerateDevices());
    } catch (error) {
      return `sound: ${wordsOf(error)}`;
    }
    if (!this.sides) return null;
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
