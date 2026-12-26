/** Fake for the assistant's `AssistantModel` port: answers what a test queued, keeps the inputs. */
interface Asked {
  system: string;
  prompt: string;
}
const USAGE = {
  model: "claude-sonnet-5-6",
  input: 1000,
  cacheWrite: 0,
  cacheRead: 0,
  output: 100,
};

export function createFakeAssistantModel() {
  const asked: Asked[] = [];
  const queue: ({ output: unknown } | { reason: string } | Error)[] = [];
  return {
    model: "claude-sonnet-5-6",
    asked,
    answer(output: unknown) {
      queue.push({ output });
    },
    unusable(reason: string) {
      queue.push({ reason });
    },
    fail(error: Error) {
      queue.push(error);
    },
    async ask(input: Asked) {
      asked.push({ system: input.system, prompt: input.prompt });
      const next = queue.shift() ?? { reason: "nothing_queued" };
      if (next instanceof Error) throw next;
      const result =
        "output" in next
          ? { status: "ok" as const, output: next.output }
          : { status: "unusable" as const, reason: next.reason };
      return { result, usage: [USAGE] };
    },
  };
}
