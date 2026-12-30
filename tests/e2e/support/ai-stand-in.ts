import { createServer } from "node:http";

/**
 * Stands in for api.anthropic.com and api.elevenlabs.io in the assistant's
 * and the voice secretary's browser tests (ADR-105, ADR-123): the worker is started with ANTHROPIC_BASE_URL and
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

/** A supplier's answer (ADR-109): nothing in it is for the asked items. */
const READ = { seller: null, items: [], delivery: null, deliveryTime: null, validUntil: null };

/** A part search (ADR-108): the pages "found", then the list made of them. */
const PART = "https://parts.example.com/board";
const FOUND = {
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5-6",
  stop_reason: "end_turn",
  content: [
    {
      type: "web_search_tool_result",
      content: [{ type: "web_search_result", url: PART, title: "Elevator part, demo shop" }],
    },
    {
      type: "text",
      text: "Found.",
      citations: [
        {
          type: "web_search_result_location",
          url: PART,
          title: "Elevator part, demo shop",
          cited_text: "Demo Lift Parts Co., US$ 185.00, min. 2 pieces, new original",
        },
      ],
    },
  ],
  usage: { input_tokens: 9000, output_tokens: 300, server_tool_use: { web_search_requests: 2 } },
};
const OFFERS = {
  candidates: [
    {
      source: 1,
      relation: "compatible",
      seller: "Demo Lift Parts Co.",
      country: "China",
      price: "US$ 185.00",
      minQuantity: "2 pieces",
      condition: "new_original",
    },
  ],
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
      if (body.includes("web_search_20250305")) return json(FOUND);
      if (body.includes('"candidates"')) return json(message(OFFERS));
      if (body.includes("deliveryTime")) return json(message(READ));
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
    // The voice secretary's line (ADR-123): an engine nobody connects from, and a pass to nowhere.
    if (request.url?.startsWith("/v1/speech-engine")) {
      const upstream_auth = { issuer: "stand-in", keys: [{ kid: "stand-in", pub: "stand-in" }] };
      const overrides = { first_message: true };
      return json({ speech_engine_id: "stand-in-engine", upstream_auth, overrides });
    }
    if (request.url?.startsWith("/v1/convai/conversation/token")) {
      return json({ token: "stand-in-pass", conversation_id: `stand-in-${Date.now()}` });
    }
    response.statusCode = 404;
    response.end();
  });
}).listen(PORT, () => console.log(`AI stand-in on ${PORT}`));
