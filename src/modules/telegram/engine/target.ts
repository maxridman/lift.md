import type { TgMessage } from "../schemas";

/**
 * Pure rules of the target dialog (M5 phase 4, ADR-063, F2 to F5).
 */
export type MessageKind = "text" | "photo" | "video" | "voice" | "audio" | "document" | "location";

/** A sender's messages within this time of each other form a burst (F5). */
export const BURST_MS = 2 * 60_000;
/** An unanswered question expires after this (the sender is asked again next time). */
export const QUESTION_MS = 2 * 60 * 60_000;
/** Text shorter than this, naming no lift, is chat, not a report: the bot doesn't ask. */
export const MIN_REPORT_TEXT = 20;

export function kindOf(message: TgMessage): MessageKind | null {
  if (message.photo && message.photo.length > 0) return "photo";
  if (message.video) return "video";
  if (message.voice) return "voice";
  if (message.audio) return "audio";
  if (message.document) return "document";
  if (message.location) return "location";
  if (message.text) return "text";
  return null;
}

export interface MediaRef {
  kind: Exclude<MessageKind, "text" | "location">;
  fileId: string;
  fileUniqueId: string;
  sizeBytes: number | null;
}

/** The file of a message; for a photo, its largest size. */
export function mediaOf(message: TgMessage): MediaRef | null {
  const pick = (
    kind: MediaRef["kind"],
    f?: { file_id: string; file_unique_id: string; file_size?: number },
  ) =>
    f
      ? { kind, fileId: f.file_id, fileUniqueId: f.file_unique_id, sizeBytes: f.file_size ?? null }
      : null;
  if (message.photo && message.photo.length > 0) {
    const largest = [...message.photo].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return pick("photo", largest);
  }
  return (
    pick("video", message.video) ??
    pick("voice", message.voice) ??
    pick("audio", message.audio) ??
    pick("document", message.document)
  );
}

/** The words of a message (text or caption). */
export function textOf(message: TgMessage): string {
  return (message.text ?? message.caption ?? "").slice(0, 4096);
}

/** A QR sticker token in the text (`.../e/<token>`), if any. */
export function qrTokenIn(text: string): string | null {
  const match = /\/e\/([a-z2-7]{16})(?![a-z2-7])/.exec(text);
  return match ? match[1]! : null;
}

export interface Earlier {
  id: string;
  burstRootId: string | null;
  mediaGroupId: string | null;
  sentAt: Date;
}

/**
 * The burst a new message joins: the same album (media group), or the
 * sender's previous message in the same chat within BURST_MS. Answers the
 * burst's root id, or null for a new root. The caller passes only the same
 * sender's messages in the same chat.
 */
export function burstRoot(
  incoming: { mediaGroupId: string | null; sentAt: Date },
  previous: Earlier | undefined,
): string | null {
  if (!previous) return null;
  const root = previous.burstRootId ?? previous.id;
  if (incoming.mediaGroupId && incoming.mediaGroupId === previous.mediaGroupId) return root;
  const gap = incoming.sentAt.getTime() - previous.sentAt.getTime();
  return gap >= 0 && gap <= BURST_MS ? root : null;
}

/** Whether to ask "which lift?" for a message nothing named. */
export function worthAsking(kind: MessageKind, text: string, hasMatches: boolean): boolean {
  if (kind !== "text") return true;
  return hasMatches || text.trim().length >= MIN_REPORT_TEXT;
}

/** A typed text this short that names a lift answers the open question; longer ones are new reports. */
export const MAX_TYPED_ANSWER = 40;
/** Past this many reports from one sender in one chat in 10 minutes, the bot stops asking (office review). */
export const MAX_ASKS_PER_10_MIN = 15;

/**
 * Paid provider calls a day (Chisinau), per sender and for everyone together
 * (M5 phase 10). Past a limit the report still reaches the office, unread:
 * no transcript, the raw words matched, an "unstructured" suggestion.
 * One report costs at most one `stt` call and two `llm` calls (understanding, sorting).
 */
export const PAID_CALLS_PER_DAY = {
  sender: { stt: 40, llm: 120 },
  everyone: { stt: 800, llm: 2400 },
} as const;
export type PaidCallKind = keyof typeof PAID_CALLS_PER_DAY.sender;

/** Callback data of the picker's buttons (at most 64 bytes). */
export type Choice =
  | { kind: "option"; index: number }
  | { kind: "other" }
  | { kind: "not_lift" }
  | { kind: "lift" }
  | { kind: "general" };

export function encodeChoice(choice: Choice): string {
  switch (choice.kind) {
    case "option":
      return `t:${choice.index}`;
    case "other":
      return "t:o";
    case "not_lift":
      return "t:n";
    case "lift":
      return "t:l";
    case "general":
      return "t:g";
  }
}

export function decodeChoice(data: string | undefined): Choice | null {
  const match = /^t:(?:([0-9])|([olng]))$/.exec(data ?? "");
  if (!match) return null;
  if (match[1] !== undefined) return { kind: "option", index: Number(match[1]) };
  return (
    {
      o: { kind: "other" },
      n: { kind: "not_lift" },
      l: { kind: "lift" },
      g: { kind: "general" },
    } as const
  )[match[2] as "o" | "n" | "l" | "g"];
}

/** A button label within Telegram's limits. */
export function buttonLabel(text: string): string {
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}
