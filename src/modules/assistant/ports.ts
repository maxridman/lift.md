import type { AttemptUsage } from "./engine/cost";

/** Ports of the assistant module (ADR-105), wired in src/composition; each has a fake. */

export interface ModelReply {
  /** "unusable": refused, cut off or not in the asked shape; it is paid all the same. */
  result: { status: "ok"; output: unknown } | { status: "unusable"; reason: string };
  /** Every billed attempt; empty when the provider didn't say. */
  usage: AttemptUsage[];
}

/** One question to a language model that answers in a fixed JSON shape and has no tools. */
export interface AssistantModel {
  readonly model: string;
  ask(input: {
    system: string;
    prompt: string;
    schema: Readonly<Record<string, unknown>>;
    maxOutputTokens: number;
  }): Promise<ModelReply>;
}

/** The provider answered with an error status, so nothing was done and nothing is billed. */
export function wasRefusedByProvider(error: unknown): boolean {
  return error instanceof Error && "status" in error && typeof error.status === "number";
}

/** The same request won't work on a retry. */
export function isPermanent(error: unknown): boolean {
  return error instanceof Error && "permanent" in error && error.permanent === true;
}

/** Speech to text for a recorded question. */
export interface Transcriber {
  readonly model: string;
  transcribe(audio: { bytes: Uint8Array; name: string; mimeType: string }): Promise<{
    text: string;
    /** Length of the speech, for its cost; null or missing when unknown. */
    seconds?: number | null;
  }>;
}

/** Text to speech for an answer. */
export interface Speaker {
  readonly model: string;
  speak(input: {
    text: string;
    language: string;
  }): Promise<{ bytes: Uint8Array; mimeType: "audio/mpeg" }>;
}
