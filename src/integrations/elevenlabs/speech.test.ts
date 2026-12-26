import { expect, it, vi } from "vitest";

import { createElevenLabsSpeaker, SpeechError } from "./speech";

const make = (response: Response) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
  return { fetch, speaker: createElevenLabsSpeaker({ apiKey: "test-key", voiceId: "v/1", fetch }) };
};

it("asks for a small MP3 in the answer's language", async () => {
  const { fetch, speaker } = make(new Response(new Uint8Array([1, 2, 3])));
  expect(await speaker.speak({ text: "Bună", language: "ro" })).toEqual({
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: "audio/mpeg",
  });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe("https://api.elevenlabs.io/v1/text-to-speech/v%2F1?output_format=mp3_22050_32");
  expect(JSON.parse(init!.body as string)).toEqual({
    text: "Bună",
    model_id: "eleven_flash_v2_5",
    language_code: "ro",
  });
});

it("tells a refused request by its status, without the text or the key", async () => {
  const { speaker } = make(new Response("secret", { status: 401 }));
  const error: unknown = await speaker.speak({ text: "private", language: "ro" }).catch((e) => e);
  expect(error).toBeInstanceOf(SpeechError);
  expect(error).toMatchObject({ status: 401 });
  expect(String(error)).not.toMatch(/private|secret|test-key/);
});
