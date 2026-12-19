/**
 * Ports of the telegram-intake module (docs/ARCHITECTURE.md section 3.7,
 * ADR-063). src/composition wires the Bot API adapter
 * (src/integrations/telegram); tests pass the fake.
 */

/** An inline keyboard: rows of buttons, each with callback data (at most 64 bytes). */
/**
 * A button under a bot message: a press the bot answers (`data`), or a link
 * that opens in the browser (`url`, https only; ADR-097 Open in CRM).
 */
export type InlineButton = { text: string; data: string } | { text: string; url: string };
export type InlineKeyboard = readonly (readonly InlineButton[])[];

export interface SendOptions {
  replyTo?: number;
  keyboard?: InlineKeyboard;
  /** No sound or vibration on the phone (quiet hours, Max 2026-12-19). */
  silent?: boolean;
}

export interface TelegramGateway {
  sendMessage(chatId: number, text: string, options?: SendOptions): Promise<{ messageId: number }>;
  /** Answers a button press (stops the spinner); the text shows as a toast. */
  answerCallback(callbackId: string, text?: string): Promise<void>;
  /** Removes the buttons of a message the bot sent. */
  clearKeyboard(chatId: number, messageId: number): Promise<void>;
  /**
   * Rewrites a message the bot sent (a visit's live card), with its buttons
   * (none: the buttons go). An unchanged text is not an error. A message
   * that is gone or too old to edit throws a permanent error with `gone: true`.
   */
  editMessage(
    chatId: number,
    messageId: number,
    text: string,
    keyboard?: InlineKeyboard,
  ): Promise<void>;
  /** Deletes a message the bot sent (an answered question; Telegram allows it for 48 hours). */
  deleteMessage(chatId: number, messageId: number): Promise<void>;
  setWebhook(url: string, secretToken: string): Promise<void>;
  setCommands(
    commands: readonly { command: string; description: string }[],
    languageCode?: string,
  ): Promise<void>;
  /** The chat menu button that opens the Mini App (ADR-066) in every private chat. */
  setMenuButton(text: string, url: string): Promise<void>;
  /** Where a file is (cloud: up to 20 MB; the local server: up to 2 GB). */
  getFile(fileId: string): Promise<{ path: string; sizeBytes: number | null }>;
  /** The bytes of a file `getFile` located, as a stream. */
  downloadFile(path: string): Promise<AsyncIterable<Uint8Array>>;
}

/** Speech to text for voice notes (M5 phase 6; ElevenLabs Scribe, ADR-063). */
export interface Transcriber {
  readonly provider: string;
  readonly model: string;
  /** Errors are thrown (the job retries); an empty result is `text: ""`. */
  transcribe(audio: {
    bytes: Uint8Array;
    name: string;
    mimeType: string;
  }): Promise<{ text: string; language: string | null; confidence: number | null }>;
}

/** What a report asks for, as the model proposed it (validated by the module, never trusted). */
export type StructurerResult =
  | { status: "ok"; output: unknown }
  /** Refused, cut off or not JSON: the report goes to the office as "please review". */
  | { status: "unusable"; reason: string };

/**
 * Turns a field report's words into proposals (M5 phase 6; Claude, ADR-063).
 * It gets the text and what kind of target it is about, nothing else (no
 * names, addresses or contacts). The output is data for a person to check.
 */
export interface FieldReportStructurer {
  readonly model: string;
  structure(input: {
    system: string;
    report: string;
    schema: Record<string, unknown>;
  }): Promise<StructurerResult>;
}

/**
 * An adapter error the same request won't get past on a retry (a 400, 413,
 * 415 or 422: the input itself). Auth and quota errors are not permanent:
 * they are retried and, if they last, end in the dead-letter queue.
 */
export function isPermanentError(error: unknown): boolean {
  return error instanceof Error && "permanent" in error && error.permanent === true;
}

/**
 * Reads the QR codes in a photo (bot v2, ADR-091: a technician photographs
 * the lift's sticker instead of typing its code). Answers the codes' texts;
 * an image it can't read answers none.
 */
export interface QrReader {
  read(image: Uint8Array): Promise<string[]>;
}
