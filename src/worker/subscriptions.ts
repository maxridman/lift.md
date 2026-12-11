import { DELIVER_SUBSCRIBER, DELIVERY_REQUESTED } from "@/modules/notifications";

/**
 * Static event registry: event type to subscriber queues
 * (docs/ARCHITECTURE.md section 3.6). The relay sends one job per subscriber.
 */
export const SUBSCRIPTIONS: Readonly<Record<string, readonly string[]>> = {
  [DELIVERY_REQUESTED]: [DELIVER_SUBSCRIBER],
};

export function subscribersOf(eventType: string): readonly string[] {
  return SUBSCRIPTIONS[eventType] ?? [];
}
