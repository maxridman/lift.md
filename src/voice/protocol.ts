import { z } from "zod";

/**
 * The words between ElevenLabs Speech Engine and us (ADR-123), as JSON text
 * frames. They send the whole conversation after each thing the caller says;
 * we answer in pieces marked with the same `event_id`, the last one final.
 */
const text = z.string().max(100_000);

const incomingSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("init"), conversation_id: z.string().min(1).max(200) }),
  z.object({
    type: z.literal("user_transcript"),
    event_id: z.union([z.number(), z.string().max(200)]).optional(),
    user_transcript: z.array(z.object({ role: z.enum(["user", "agent"]), content: text })).max(500),
  }),
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("close") }),
  z.object({ type: z.literal("error"), message: text.optional() }),
]);
export type Incoming = z.infer<typeof incomingSchema>;
export type EventId = Extract<Incoming, { type: "user_transcript" }>["event_id"];

/** Null for anything we don't know: the provider may add messages. */
export function parseIncoming(frame: string): Incoming | null {
  try {
    return incomingSchema.safeParse(JSON.parse(frame)).data ?? null;
  } catch {
    return null;
  }
}

export const initAck = (scheme: string) => ({
  type: "init_ack",
  auth_scheme: scheme,
  sdk_name: "lift.md",
  sdk_version: "1",
});
export const pong = { type: "pong" };
export const words = (content: string, eventId: EventId, isFinal: boolean) => ({
  type: "agent_response",
  content,
  event_id: eventId,
  is_final: isFinal,
});
