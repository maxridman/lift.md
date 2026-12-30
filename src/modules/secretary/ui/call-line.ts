import type { ActionResult } from "@/platform/action";
import type { Problem } from "@/platform/problem";
import { callAction } from "@/ui";

import { CONNECT_MS } from "../engine/limits";
import type { CallView } from "../service/calls";
import { CallSound, type Side, type SoundLine } from "./call-sound";

/** The call window's server actions, passed in by the app. */
export interface CallActions {
  request: (raw: unknown) => Promise<ActionResult<CallView>>;
  join: (raw: unknown) => Promise<ActionResult<{ token: string; greeting: string }>>;
  hangUp: (raw: unknown) => Promise<ActionResult<null>>;
}

/** What went wrong on the browser's side; the rest are the server's reasons. */
export type CallTrouble = "microphone" | "lost" | NonNullable<CallView["failure"]>;
export interface Spoken {
  key: string;
  by: "me" | "her";
  text: string;
}
export interface CallState {
  phase: "microphone" | "dialing" | "talking" | "ended";
  call: CallView | null;
  /** Why it ended, when it wasn't simply hung up. */
  trouble: CallTrouble | null;
  /** She is talking now; otherwise she listens. */
  speaking: boolean;
  muted: boolean;
  /** Where she sounds on a phone; null when there is nothing to switch. */
  side: Side | null;
  /** The sound is moving; the microphone may be changing with it. */
  switching: boolean;
  said: readonly Spoken[];
}
export const NEW_CALL: CallState = {
  phase: "microphone",
  call: null,
  trouble: null,
  speaking: false,
  muted: false,
  side: null,
  switching: false,
  said: [],
};

/** How often the window looks for the line, and then for the records she opened. */
const LINE_LOOK_MS = 400;
const RECORDS_LOOK_MS = 3_000;
/** As much of the provider's own words about a lost call as the server logs. */
const PROBLEM_CHARS = 300;
/** A little longer than the server waits, so its own reason is shown. */
const GIVE_UP_MS = CONNECT_MS + 5_000;

interface Line extends SoundLine {
  endSession: () => Promise<void>;
  setMicMuted: (muted: boolean) => void;
}

const isAudioReady = (event: unknown) =>
  typeof event === "object" &&
  event !== null &&
  "type" in event &&
  event.type === "audio_element_ready";
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const releaseStream = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());

/** The caller's call, or null when the network missed once: the next look asks again. */
async function look(id: string): Promise<CallView | null> {
  try {
    const response = await fetch(`/api/v1/secretary/calls/${id}`, { credentials: "same-origin" });
    return response.ok ? ((await response.json()) as CallView) : null;
  } catch {
    return null;
  }
}

/**
 * One call from the first ring to the last word (ADR-123): the microphone,
 * the line from our server, then the voice connection itself, which runs
 * between the browser and the provider. Nothing said is kept after the window
 * closes.
 */
export class CallLine {
  private state = NEW_CALL;
  private line: Line | null = null;
  private over = false;
  private readonly sound = new CallSound();
  /** What the provider said went wrong, for our log. */
  private problems: string[] = [];
  /** Where a phone last really played; not a problem, so it comes after them. */
  private output: string | null = null;

  constructor(
    private readonly actions: CallActions,
    private readonly onChange: (state: CallState) => void,
    private readonly onProblem: (problem: Problem) => void,
  ) {}

  private set(change: Partial<CallState>) {
    this.state = { ...this.state, ...change };
    this.onChange(this.state);
  }

  async start(): Promise<void> {
    let microphone: MediaStream;
    try {
      microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return this.end("microphone");
    }
    const aloud = await this.sound.prepare();
    if (aloud) this.note(aloud);
    this.set({ side: this.sound.side });
    // Held until the line has its own, so a phone doesn't ask twice.
    try {
      if (!this.over) await this.dial();
    } catch (error) {
      this.note(error instanceof Error ? error.message : String(error));
      this.end("lost");
    } finally {
      releaseStream(microphone);
    }
  }

  private async dial(): Promise<void> {
    this.set({ phase: "dialing" });
    const asked = await callAction(() => this.actions.request({}));
    if (!asked.ok) {
      if (!this.over) this.onProblem(asked.problem);
      return this.end(null);
    }
    this.set({ call: asked.data });
    // Hung up while the server was answering.
    if (this.over) return this.tellServer();
    const ready = await this.waitForLine(asked.data.id);
    if (this.over) return;
    if (ready?.status !== "ready") return this.end(ready?.failure ?? "unavailable");
    const joined = await callAction(() => this.actions.join({ callId: ready.id }));
    if (this.over) return;
    if (!joined.ok) {
      this.onProblem(joined.problem);
      return this.end(null);
    }
    await this.connect(joined.data);
    if (!this.over) void this.follow(ready.id);
  }

  private async waitForLine(id: string): Promise<CallView | null> {
    const until = Date.now() + GIVE_UP_MS;
    while (!this.over && Date.now() < until) {
      const call = await look(id);
      if (call && call.status !== "requested") {
        this.set({ call });
        return call;
      }
      await wait(LINE_LOOK_MS);
    }
    return null;
  }

  private async connect({ token, greeting }: { token: string; greeting: string }): Promise<void> {
    const { Conversation } = await import("@elevenlabs/client");
    const { inputDeviceId } = this.sound;
    const line = await Conversation.startSession({
      conversationToken: token,
      connectionType: "webrtc",
      ...(inputDeviceId ? { inputDeviceId } : {}),
      ...(greeting ? { overrides: { agent: { firstMessage: greeting } } } : {}),
      onConnect: () => !this.over && this.set({ phase: "talking" }),
      onModeChange: ({ mode }) => this.set({ speaking: mode === "speaking" }),
      onMessage: ({ message, role, event_id }) => this.hear(role, message, event_id),
      onError: (message) => this.note(message),
      // Tells, among others, that the element with her voice is on the page.
      onDebug: (event) => void (isAudioReady(event) && this.takeSound()),
      onDisconnect: (details) => this.dropped(details),
    });
    if (this.over) await line.endSession();
    else this.line = line;
  }

  private async takeSound(): Promise<void> {
    const aloud = await this.sound.take();
    if (aloud) this.note(aloud);
    if (this.over) return;
    this.set({ side: this.sound.side });
    void this.noteOutput();
  }

  private async noteOutput(): Promise<void> {
    const where = await this.sound.check();
    if (where) this.output = where;
  }

  private note(problem: string) {
    // One line of plain text, as the server asks.
    this.problems.push(problem.replace(/[\s\p{Cc}]+/gu, " ").trim());
  }

  /** She hangs up only when asked to; a line she closes before the caller has spoken is a lost one. */
  private dropped(details: { reason: string; message?: string }) {
    const { reason, message } = details;
    const spoke = this.state.said.some((s) => s.by === "me");
    const lost = reason === "error" || (reason === "agent" && !spoke);
    if (lost) this.note(message ?? "ended by the provider");
    this.end(lost ? "lost" : null);
  }

  /** What was said, for the screen. The same event again replaces its line. */
  private hear(role: "user" | "agent", message: string, eventId: number) {
    const text = message.trim();
    if (!text || this.over) return;
    const said: Spoken = {
      key: `${role}:${eventId}`,
      by: role === "user" ? "me" : "her",
      text,
    };
    const known = this.state.said.some((s) => s.key === said.key);
    this.set({
      said: known
        ? this.state.said.map((s) => (s.key === said.key ? said : s))
        : [...this.state.said, said],
    });
  }

  /** Shows the records she opened while the call lasts. */
  private async follow(id: string): Promise<void> {
    while (!this.over) {
      await wait(RECORDS_LOOK_MS);
      if (this.over) return;
      const call = await look(id);
      if (!call) continue;
      this.set({ call });
      if (call.status === "ended" || call.status === "failed") return this.end(call.failure);
    }
  }

  mute(muted: boolean) {
    this.line?.setMicMuted(muted);
    this.set({ muted });
  }

  /** To the ear or aloud; straight from the tap, as Safari asks. */
  async switchTo(side: Side): Promise<void> {
    // One at a time: two at once would leave a second microphone that Mute doesn't reach.
    if (!this.line || this.state.switching) return;
    this.set({ switching: true });
    try {
      await this.sound.switchTo(side, this.line);
    } catch (error) {
      // The sound stays where it was, and so does the button.
      this.note(`sound: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.set({ side: this.sound.side, switching: false });
    void this.noteOutput();
  }

  hangUp() {
    this.end(null);
  }

  private end(trouble: CallTrouble | null) {
    if (this.over) return;
    this.over = true;
    this.set({ phase: "ended", trouble, speaking: false });
    this.sound.close();
    const line = this.line;
    this.line = null;
    // The line may be gone already; the server is told either way.
    void line?.endSession().catch(() => undefined);
    this.tellServer();
  }

  private tellServer() {
    const id = this.state.call?.id;
    if (!id) return;
    const problem = [...this.problems, ...(this.output ? [this.output] : [])]
      .join("; ")
      .slice(0, PROBLEM_CHARS);
    void callAction(() => this.actions.hangUp({ callId: id, ...(problem ? { problem } : {}) }));
  }
}
