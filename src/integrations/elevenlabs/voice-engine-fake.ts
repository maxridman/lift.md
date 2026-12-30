/** Fake for the secretary's `VoiceProvider` port: engines in memory, lines numbered. */
export function createFakeVoice() {
  const saved: { config: unknown; engineId: string | null }[] = [];
  const errors: Error[] = [];
  const asked: string[] = [];
  const reports: { status: string; error: string | null }[] = [];
  let greets = true;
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
    greets,
  });
  return {
    defaultVoiceId: "JBFqnCBsd6RMkjVDRZzb",
    saved,
    /** Conversations asked about, and what to answer, in order; then "failed". */
    asked,
    reports,
    reads: () => reads,
    /** The provider refuses, or again allows, a greeting of our own. */
    setGreets(value: boolean) {
      greets = value;
    },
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
    async tryLine(engineId: string) {
      maybeFail();
      return `closed 1008 ${engineId}`;
    },
    async readLine(conversationId: string) {
      maybeFail();
      asked.push(conversationId);
      const { status, error } = reports.shift() ?? { status: "failed", error: "1002 quota" };
      return { over: status !== "in-progress", status, error, ending: null, plan: "free" };
    },
  };
}
