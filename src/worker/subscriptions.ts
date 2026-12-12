import { FILE_UPLOADED, VERIFY_SUBSCRIBER } from "@/modules/documents";
import { DELIVER_SUBSCRIBER, DELIVERY_REQUESTED } from "@/modules/notifications";
import {
  COMMIT_SUBSCRIBER,
  IMPORT_COMMIT_REQUESTED,
  IMPORT_REQUESTED,
  VALIDATE_SUBSCRIBER,
} from "@/modules/register";

/**
 * Static event registry: event type to subscriber queues
 * (docs/ARCHITECTURE.md section 3.6). The relay sends one job per subscriber.
 */
export const SUBSCRIPTIONS: Readonly<Record<string, readonly string[]>> = {
  [DELIVERY_REQUESTED]: [DELIVER_SUBSCRIBER],
  [IMPORT_REQUESTED]: [VALIDATE_SUBSCRIBER],
  [IMPORT_COMMIT_REQUESTED]: [COMMIT_SUBSCRIBER],
  [FILE_UPLOADED]: [VERIFY_SUBSCRIBER],
};

export function subscribersOf(eventType: string): readonly string[] {
  return SUBSCRIPTIONS[eventType] ?? [];
}
