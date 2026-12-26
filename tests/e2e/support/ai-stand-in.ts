import { createServer } from "node:http";

/**
 * Stands in for api.anthropic.com and api.elevenlabs.io in the assistant's
 * browser test (ADR-105): the worker is started with ANTHROPIC_BASE_URL and
 * ELEVENLABS_BASE_URL set to it, so no test spends money or sends a word out.
 * Start: `pnpm exec tsx tests/e2e/support/ai-stand-in.ts` (AI_STAND_IN_PORT, 4011).
 */
const PORT = Number(process.env.AI_STAND_IN_PORT ?? 4011);
/** A question with this word is one the Help doesn't cover. */
const UNKNOWN = "submarine";

const PICK = { articleIds: ["stops"] };
const ANSWER = {
  answered: true,
  answer: "Open Stops To Confirm.\nPress Confirm on the stop.",
  guideId: "confirm-stop",
  articleIds: ["stops"],
  usedCompanyRule: false,
};
const NOT_COVERED = {
  answered: false,
  answer: "",
  guideId: null,
  articleIds: [],
  usedCompanyRule: false,
};

const message = (reply: unknown) => ({
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5-6",
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify(reply) }],
  usage: { input_tokens: 1000, output_tokens: 100 },
});

createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const body = Buffer.concat(chunks).toString("latin1");
    const json = (value: unknown) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(value));
    };
    if (request.url?.startsWith("/v1/messages")) {
      if (!body.includes("usedCompanyRule")) return json(message(PICK));
      return json(message(body.includes(UNKNOWN) ? NOT_COVERED : ANSWER));
    }
    if (request.url?.startsWith("/v1/speech-to-text")) {
      return json({
        text: "How do I confirm a stop?",
        language_code: "eng",
        language_probability: 0.99,
        words: [{ text: "stop", start: 1, end: 1.8 }],
      });
    }
    if (request.url?.startsWith("/v1/text-to-speech")) {
      response.setHeader("content-type", "audio/mpeg");
      return response.end(Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]));
    }
    response.statusCode = 404;
    response.end();
  });
}).listen(PORT, () => console.log(`AI stand-in on ${PORT}`));
