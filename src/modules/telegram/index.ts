/** The telegram-intake module's public API (docs/ARCHITECTURE.md section 4.2, ADR-063). */
export { chatDecisionSchema, chatIdSchema, noInputSchema, userIdSchema } from "./schemas";
export type { InlineKeyboard, SendOptions, TelegramGateway } from "./ports";
export {
  approveTelegramGroup,
  blockTelegramGroup,
  type GroupContext,
  listTelegramGroups,
  type TelegramGroup,
} from "./service/chats";
export {
  PROCESS_SUBSCRIBER,
  type ProcessOutcome,
  processUpdate,
  receiveUpdate,
  sweepTelegramInbox,
  UPDATE_RECEIVED,
} from "./service/inbox";
export {
  createLinkCode,
  getMyTelegramLink,
  type LinkCode,
  listTelegramUsers,
  type MyTelegramLink,
  type Team,
  type TelegramUser,
  unlinkMyTelegram,
  unlinkTelegramUser,
} from "./service/links";
export { handleWebhook, WEBHOOK_MAX_BYTES } from "./service/webhook";
export { OUTBOUND_QUEUED, SEND_SUBSCRIBER, sendOutbound } from "./service/outbound";
export {
  CLOUD_FILE_LIMIT,
  FETCH_SUBSCRIBER,
  type FetchDeps,
  fetchMedia,
  type FetchOutcome,
  MEDIA_RECEIVED,
} from "./service/media";
