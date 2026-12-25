/**
 * ElevenLabs text-to-speech adapter for the assistant's `Speaker` port
 * (structural; ADR-105 step 4). One POST with Node fetch, no SDK (ADR-063);
 * the answer is a small MP3. The key needs the text-to-speech right. Errors
 * never carry the key or the text.
 */
export interface SpeechOptions {
  apiKey: string;
  voiceId: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class SpeechError extends Error {
  constructor(readonly status: number) {
    super(`ElevenLabs text-to-speech answered ${status}`);
  }
}

export function createElevenLabsSpeaker(options: SpeechOptions) {
  const model = options.model ?? "eleven_flash_v2_5";
  const origin = (options.baseUrl ?? "https://api.elevenlabs.io").replace(/\/$/, "");
  // 22 kHz at 32 kbit/s: plenty for a voice, and a minute is a quarter of a megabyte.
  const url = `${origin}/v1/text-to-speech/${encodeURIComponent(options.voiceId)}?output_format=mp3_22050_32`;
  const doFetch = options.fetch ?? fetch;
  return {
    model,
    async speak(input: { text: string; language: string }) {
      const response = await doFetch(url, {
        method: "POST",
        headers: { "xi-api-key": options.apiKey, "content-type": "application/json" },
        body: JSON.stringify({
          text: input.text,
          model_id: model,
          language_code: input.language,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      });
      if (!response.ok) throw new SpeechError(response.status);
      return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        mimeType: "audio/mpeg" as const,
      };
    },
  };
}
