/** Fake for the secretary's `TalkModel` port: scripted steps, and the requests it was given. */
interface Step {
  text?: string[];
  calls?: { name: string; input: unknown }[];
  stop?: "refusal" | "max_tokens";
  error?: Error;
  /** Waits here after the words, until the request is stopped. */
  hang?: boolean;
}

export function createFakeTalker(steps: Step[] = []) {
  const requests: { model: string; system: string; messages: unknown; allowTools: boolean }[] = [];
  const queue = [...steps];
  return {
    requests,
    next(...more: Step[]) {
      queue.push(...more);
    },
    async *stream(request: {
      model: string;
      system: string;
      messages: readonly unknown[];
      allowTools: boolean;
      signal: AbortSignal;
    }) {
      const { model, system, messages, allowTools, signal } = request;
      requests.push({ model, system, messages: structuredClone(messages), allowTools });
      const step = queue.shift() ?? { text: ["OK."] };
      if (step.error) throw step.error;
      const usage = { model, input: 1000, cacheWrite: 0, cacheRead: 0, output: 1 };
      yield { type: "usage" as const, usage };
      const text = step.text ?? [];
      for (const part of text) yield { type: "text" as const, text: part };
      if (step.hang) {
        await new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      const calls = (step.calls ?? []).map((c, i) => ({ id: `t${requests.length}_${i}`, ...c }));
      yield { type: "usage" as const, usage: { ...usage, output: 50 } };
      yield {
        type: "done" as const,
        stop: step.stop ?? (calls.length ? ("tool_use" as const) : ("end_turn" as const)),
        content: [
          ...(text.length ? [{ type: "text", text: text.join("") }] : []),
          ...calls.map((c) => ({ type: "tool_use", ...c })),
        ],
        calls,
      };
    },
  };
}
