/**
 * ElevenLabs Scribe speech-to-text adapter for the telegram-intake
 * `Transcriber` port (structural; M5 phase 6, ADR-063). One multipart POST
 * with Node fetch, no SDK. Language is detected (Romanian or Russian).
 * Errors are thrown for the job to retry; the key never reaches a log.
 */
export interface ScribeOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** ISO 639-3 codes Scribe answers with, as the 2-letter codes the bot uses. */
const TWO_LETTER: Record<string, string> = {
  ron: "ro",
  rum: "ro",
  rus: "ru",
  eng: "en",
  ukr: "uk",
};

export class ScribeError extends Error {
  constructor(
    readonly status: number,
    /** 400, 413, 415 or 422: the same request won't work on a retry. */
    readonly permanent: boolean,
  ) {
    super(`ElevenLabs speech-to-text answered ${status}`);
  }
}

/** Not a ScribeError: the call was answered, so it may well be billed. */
const UNREADABLE = "ElevenLabs speech-to-text sent an unreadable answer";

/** Where the last word ends, for the cost; null when the answer has no word times. */
function spokenSeconds(words: unknown): number | null {
  if (!Array.isArray(words)) return null;
  const end = (words.at(-1) as { end?: unknown } | undefined)?.end;
  return typeof end === "number" && Number.isFinite(end) && end >= 0 ? end : null;
}

export function createScribeTranscriber(options: ScribeOptions) {
  const model = options.model ?? "scribe_v2";
  const url = `${(options.baseUrl ?? "https://api.elevenlabs.io").replace(/\/$/, "")}/v1/speech-to-text`;
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5 * 60_000;

  return {
    provider: "elevenlabs",
    model,
    async transcribe(audio: { bytes: Uint8Array; name: string; mimeType: string }) {
      const form = new FormData();
      form.append("model_id", model);
      form.append("tag_audio_events", "false");
      form.append(
        "file",
        new Blob([audio.bytes as Uint8Array<ArrayBuffer>], { type: audio.mimeType }),
        audio.name,
      );
      const response = await doFetch(url, {
        method: "POST",
        headers: { "xi-api-key": options.apiKey },
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        // Only the input itself can be wrong for good; auth and quota errors are retried.
        const permanent = [400, 413, 415, 422].includes(response.status);
        throw new ScribeError(response.status, permanent);
      }
      let body: {
        text?: unknown;
        language_code?: unknown;
        language_probability?: unknown;
        words?: { end?: unknown }[];
      };
      try {
        body = (await response.json()) as typeof body;
      } catch {
        throw new Error(UNREADABLE);
      }
      if (typeof body.text !== "string") throw new Error(UNREADABLE);
      const code = typeof body.language_code === "string" ? body.language_code.toLowerCase() : null;
      const probability =
        typeof body.language_probability === "number" &&
        body.language_probability >= 0 &&
        body.language_probability <= 1
          ? body.language_probability
          : null;
      return {
        text: body.text.trim(),
        language: code ? (TWO_LETTER[code] ?? code.slice(0, 8)) : null,
        confidence: probability,
        seconds: spokenSeconds(body.words),
      };
    },
  };
}
