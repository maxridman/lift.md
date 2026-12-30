/** Fake for the secretary's `VoiceProvider` port: engines in memory, lines numbered. */
export function createFakeVoice() {
  const saved: { config: unknown; engineId: string | null }[] = [];
  const errors: Error[] = [];
  let lines = 0;
  let reads = 0;
  const maybeFail = () => {
    const error = errors.shift();
    if (error) throw error;
  };
  const identity = (engineId: string) => ({
    engineId,
    issuer: "https://api.elevenlabs.io/v1/oidc/workspaces/ws_test",
    keys: [{ kid: "k1", pub: "AAAA" }],
  });
  return {
    defaultVoiceId: "JBFqnCBsd6RMkjVDRZzb",
    saved,
    reads: () => reads,
    fail(error: Error) {
      errors.push(error);
    },
    async saveEngine(config: { locale: string }, engineId: string | null) {
      maybeFail();
      saved.push({ config, engineId });
      return identity(engineId ?? `seng_${config.locale}`);
    },
    async readEngine(engineId: string) {
      maybeFail();
      reads += 1;
      return identity(engineId);
    },
    async openLine(engineId: string) {
      maybeFail();
      lines += 1;
      return { token: `token_${lines}`, conversationId: `conv_${engineId}_${lines}` };
    },
  };
}
