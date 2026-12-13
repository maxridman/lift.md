/** Fake for the telegram-intake `Transcriber` port: answers what a test queued, and keeps the inputs. */
export function createFakeTranscriber() {
  const heard: { name: string; mimeType: string; size: number }[] = [];
  const answers: ({ text: string; language: string | null; confidence: number | null } | Error)[] =
    [];
  return {
    provider: "fake",
    model: "fake-stt",
    heard,
    answer(text: string, language: string | null = "ro", confidence: number | null = 0.98) {
      answers.push({ text, language, confidence });
    },
    fail(error = new Error("stt unavailable")) {
      answers.push(error);
    },
    async transcribe(audio: { bytes: Uint8Array; name: string; mimeType: string }) {
      heard.push({ name: audio.name, mimeType: audio.mimeType, size: audio.bytes.byteLength });
      const next = answers.shift() ?? { text: "", language: null, confidence: null };
      if (next instanceof Error) throw next;
      return next;
    },
  };
}
