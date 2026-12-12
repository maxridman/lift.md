import {
  BANK_IMPORT_COMMIT_REQUESTED,
  BANK_IMPORT_REQUESTED,
  COMMIT_IMPORT_SUBSCRIBER,
  INGEST_SUBSCRIBER,
} from "@/modules/bank";
import {
  EFACTURA_POST_SUBSCRIBER,
  EFACTURA_UPLOAD_REQUESTED,
  GENERATE_SUBSCRIBER,
  PERIOD_GENERATION_REQUESTED,
  REFRESH_SUBSCRIBER,
  RENDER_PDF_SUBSCRIBER,
  STATEMENT_APPROVED,
} from "@/modules/billing";
import { FILE_UPLOADED, VERIFY_SUBSCRIBER } from "@/modules/documents";
import { DELIVER_SUBSCRIBER, DELIVERY_REQUESTED } from "@/modules/notifications";
import {
  COMMIT_SUBSCRIBER,
  IMPORT_COMMIT_REQUESTED,
  IMPORT_REQUESTED,
  VALIDATE_SUBSCRIBER,
} from "@/modules/register";

import { REFRESH_EVENTS } from "./handlers/billing";

/**
 * Static event registry: event type to subscriber queues
 * (docs/ARCHITECTURE.md section 3.6). The relay sends one job per subscriber.
 */
export const SUBSCRIPTIONS: Readonly<Record<string, readonly string[]>> = {
  [DELIVERY_REQUESTED]: [DELIVER_SUBSCRIBER],
  [IMPORT_REQUESTED]: [VALIDATE_SUBSCRIBER],
  [IMPORT_COMMIT_REQUESTED]: [COMMIT_SUBSCRIBER],
  [FILE_UPLOADED]: [VERIFY_SUBSCRIBER],
  [BANK_IMPORT_REQUESTED]: [INGEST_SUBSCRIBER],
  [BANK_IMPORT_COMMIT_REQUESTED]: [COMMIT_IMPORT_SUBSCRIBER],
  [PERIOD_GENERATION_REQUESTED]: [GENERATE_SUBSCRIBER],
  [STATEMENT_APPROVED]: [RENDER_PDF_SUBSCRIBER],
  [EFACTURA_UPLOAD_REQUESTED]: [EFACTURA_POST_SUBSCRIBER],
  ...Object.fromEntries(REFRESH_EVENTS.map((type) => [type, [REFRESH_SUBSCRIBER]])),
};

export function subscribersOf(eventType: string): readonly string[] {
  return SUBSCRIPTIONS[eventType] ?? [];
}
