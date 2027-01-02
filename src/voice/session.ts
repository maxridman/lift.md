import { WebSocket } from "ws";

import {
  type AnswerFacts,
  answerCall,
  answerTurn,
  type Conversation,
  finishCall,
  isCallLive,
  MAX_CALL_SECONDS,
  secretaryWorker,
  type TalkModel,
} from "@/modules/secretary";
import type { Db } from "@/platform/db/transaction";
import type { Logger } from "@/platform/logger";

import { type Incoming, initAck, parseIncoming, pong, words } from "./protocol";

export interface SessionTimes {
  /** How long a connection may wait before it names its conversation. */
  helloMs: number;
  /** The longest call, with a little over the provider's own limit. */
  callMs: number;
  /** Time to say the last sentence before the line is closed. */
  goodbyeMs: number;
  pingMs: number;
  /** A dropped connection may come back within this. */
  graceMs: number;
}
const TIMES: SessionTimes = {
  helloMs: 10_000,
  callMs: (MAX_CALL_SECONDS + 30) * 1000,
  goodbyeMs: 6_000,
  pingMs: 20_000,
  graceMs: 3_000,
};

interface SessionOptions {
  db: Db;
  log: Logger;
  model: TalkModel;
  engineId: string;
  authScheme: string;
  /** The connection each call is on now: the provider may connect again. */
  lines: Map<string, WebSocket>;
  times?: Partial<SessionTimes>;
}
type Transcript = Extract<Incoming, { type: "user_transcript" }>;

const spokenWords = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * One call, from the provider's first message to the closed line. What is
 * said is never logged. A new transcript stops the answer in progress: the
 * caller has spoken over it. Resolves once the call's end is written.
 */
export function holdConversation(ws: WebSocket, options: SessionOptions): Promise<void> {
  const { db, model, engineId } = options;
  const times = { ...TIMES, ...options.times };
  let log = options.log;
  let talk: Conversation | null = null;
  let current: { id: Transcript["event_id"]; asked: string; stop: AbortController } | null = null;
  let alive = true;
  /** Messages are handled in order; an answer runs beside them, so it can be stopped. */
  let queue = Promise.resolve();
  /** Answers still running, also stopped ones: each has its cost to write. */
  const answers = new Set<Promise<void>>();

  const send = (message: object) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };
  const onError = (error: unknown) => log.error({ err: error }, "voice call problem");

  const begin = async (conversationId: string) => {
    if (talk) return;
    talk = await answerCall(db, secretaryWorker(), { conversationId, engineId });
    if (!talk) {
      log.warn("voice connection refused: no such call");
      return ws.close(1008, "unknown conversation");
    }
    clearTimeout(hello);
    log = log.child({ callId: talk.callId });
    options.lines.get(talk.callId)?.close(1000, "replaced");
    options.lines.set(talk.callId, ws);
    log.info("call answered");
    send(initAck(options.authScheme));
  };

  const answer = async (now: Conversation, heard: Transcript) => {
    const id = heard.event_id;
    const last = heard.user_transcript.at(-1);
    const asked = spokenWords(last?.content ?? "");
    // The same question again, maybe with our own words after it or other commas. With
    // more words it is a new one: the first came in a pause.
    const same = last?.role !== "user" || current?.asked === asked;
    if (current && id !== undefined && current.id === id && same) return;
    current?.stop.abort();
    const mine = { id, asked, stop: new AbortController() };
    current = mine;
    const { signal } = mine.stop;
    const started = Date.now();
    const facts: { how?: AnswerFacts } = {};
    const outcome = await answerTurn(db, secretaryWorker(), now, heard.user_transcript, {
      model,
      signal,
      say: (content) => send(words(content, id, false)),
      onError,
      onAnswer: (how) => {
        facts.how = how;
      },
    });
    log.info({ outcome, ms: Date.now() - started, ...facts.how }, "question handled");
    if (signal.aborted) return;
    send(words("", id, true));
    current = null;
    if (outcome === "over") setTimeout(() => ws.close(1000, "call over"), times.goodbyeMs).unref();
  };

  const handle = async (message: Incoming) => {
    if (message.type === "init") return begin(message.conversation_id);
    if (message.type === "ping") return send(pong);
    if (message.type === "close") return ws.close(1000, "closed by the provider");
    if (message.type === "error") return log.warn("the voice provider reported an error");
    if (!talk) return;
    const running: Promise<void> = answer(talk, message)
      .catch(onError)
      .finally(() => answers.delete(running));
    answers.add(running);
  };

  /** Hung up or replaced by a newer call in the CRM, while the provider holds the line. */
  const closeIfOver = async () => {
    if (!talk || (await isCallLive(db, secretaryWorker(), { callId: talk.callId }))) return;
    ws.close(1000, "call over");
  };

  const hello = setTimeout(() => ws.close(1008, "no conversation"), times.helloMs);
  const longest = setTimeout(() => ws.close(1000, "call too long"), times.callMs);
  const pinger = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
    closeIfOver().catch(onError);
  }, times.pingMs);
  ws.on("pong", () => {
    alive = true;
  });
  ws.on("message", (data: Buffer, isBinary) => {
    const message = isBinary ? null : parseIncoming(data.toString("utf8"));
    if (message) queue = queue.then(() => handle(message)).catch(onError);
  });
  ws.on("error", (error) => log.warn({ err: error }, "voice socket error"));

  return new Promise((resolve) => {
    ws.on("close", () => {
      clearTimeout(hello);
      clearTimeout(longest);
      clearInterval(pinger);
      current?.stop.abort();
      const end = async () => {
        await Promise.all(answers);
        if (!talk) return;
        const { callId } = talk;
        const isLast = () => options.lines.get(callId) === ws;
        if (isLast()) await new Promise((r) => setTimeout(r, times.graceMs));
        if (!isLast()) return;
        options.lines.delete(callId);
        await finishCall(db, secretaryWorker(), { callId });
        log.info("call ended");
      };
      // The worker's sweep ends it if this fails.
      queue.then(end).catch(onError).finally(resolve);
    });
  });
}
