import { describe, expect, it } from "vitest";

import { createScribeTranscriber, ScribeError } from "./scribe";

/** A response shaped like Scribe's (docs: language_code, language_probability, text, words). */
const RECORDED = {
  language_code: "rus",
  language_probability: 0.97,
  text: " Лифт на Штефан чел Маре 12 стоит с половины одиннадцатого, нужен контактор. ",
  words: [{ text: "Лифт", type: "word", logprob: -0.1, start: 0.1, end: 0.4, speaker_id: null }],
};

function recorder(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const doFetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, doFetch };
}

const audio = {
  bytes: new Uint8Array([79, 103, 103, 83]),
  name: "voice.ogg",
  mimeType: "audio/ogg",
};

describe("ElevenLabs Scribe adapter", () => {
  it("posts the file with the model and key and reads text and language", async () => {
    const { calls, doFetch } = recorder(200, RECORDED);
    const stt = createScribeTranscriber({ apiKey: "test-key", fetch: doFetch });
    const result = await stt.transcribe(audio);
    expect(result).toEqual({
      text: "Лифт на Штефан чел Маре 12 стоит с половины одиннадцатого, нужен контактор.",
      language: "ru",
      confidence: 0.97,
      seconds: 0.4,
    });
    expect(calls[0]!.url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(new Headers(calls[0]!.init.headers).get("xi-api-key")).toBe("test-key");
    const form = calls[0]!.init.body as FormData;
    expect(form.get("model_id")).toBe("scribe_v2");
    expect((form.get("file") as File).name).toBe("voice.ogg");
    expect(form.has("language_code")).toBe(false); // detected, Romanian or Russian
  });

  it("maps Romanian and passes unknown codes through, bounded", async () => {
    const { doFetch } = recorder(200, { ...RECORDED, language_code: "ron" });
    expect(
      (await createScribeTranscriber({ apiKey: "k", fetch: doFetch }).transcribe(audio)).language,
    ).toBe("ro");
    const other = recorder(200, {
      ...RECORDED,
      language_code: "xyzlonglanguage",
      language_probability: 7,
    });
    const result = await createScribeTranscriber({ apiKey: "k", fetch: other.doFetch }).transcribe(
      audio,
    );
    expect(result).toMatchObject({ language: "xyzlongl", confidence: null });
  });

  it("throws retryable errors for 429, 5xx and auth or quota, permanent for bad input", async () => {
    for (const [status, permanent] of [
      [429, false],
      [503, false],
      [401, false],
      [402, false],
      [422, true],
      [413, true],
    ] as const) {
      const { doFetch } = recorder(status, { detail: "x" });
      const error = await createScribeTranscriber({ apiKey: "k", fetch: doFetch })
        .transcribe(audio)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScribeError);
      expect((error as ScribeError).permanent).toBe(permanent);
      expect(String(error)).not.toContain('k"');
    }
  });

  it("refuses a body without text, as a call that may be billed", async () => {
    const { doFetch } = recorder(200, { language_code: "ron" });
    await expect(
      createScribeTranscriber({ apiKey: "k", fetch: doFetch }).transcribe(audio),
    ).rejects.toSatisfy((e) => e instanceof Error && !(e instanceof ScribeError));
  });
});
