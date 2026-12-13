/** Fake for the telegram-intake `FieldReportStructurer` port: answers what a test queued, keeps the inputs. */
type Result = { status: "ok"; output: unknown } | { status: "unusable"; reason: string };

export function createFakeStructurer() {
  const asked: { system: string; report: string }[] = [];
  const answers: (Result | Error)[] = [];
  return {
    model: "fake-llm",
    asked,
    answer(output: unknown) {
      answers.push({ status: "ok", output });
    },
    unusable(reason = "refusal") {
      answers.push({ status: "unusable", reason });
    },
    fail(error = new Error("llm unavailable")) {
      answers.push(error);
    },
    async structure(input: { system: string; report: string; schema: Record<string, unknown> }) {
      asked.push({ system: input.system, report: input.report });
      const next = answers.shift() ?? { status: "ok" as const, output: { items: [] } };
      if (next instanceof Error) throw next;
      return next;
    },
  };
}
