/** Fake for the assistant's `Speaker` port: a few bytes of "MP3", and the texts it was given. */
export function createFakeSpeaker() {
  const said: { text: string; language: string }[] = [];
  const errors: Error[] = [];
  return {
    model: "eleven_flash_v2_5",
    said,
    fail(error: Error) {
      errors.push(error);
    },
    async speak(input: { text: string; language: string }) {
      said.push(input);
      const error = errors.shift();
      if (error) throw error;
      return { bytes: new Uint8Array([0x49, 0x44, 0x33]), mimeType: "audio/mpeg" as const };
    },
  };
}
