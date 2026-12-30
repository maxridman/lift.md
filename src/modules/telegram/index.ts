/** The telegram-intake module's public API (docs/ARCHITECTURE.md section 4.2, ADR-063). */
export {
  chatDecisionSchema,
  chatIdSchema,
  noInputSchema,
  QUERIES_LIMIT,
  rejectSuggestionSchema,
  reviewFormSchema,
  sectionSchema,
  userIdSchema,
} from "./schemas";
export type {
  FieldReportStructurer,
  InlineKeyboard,
  SendOptions,
  StructurerResult,
  TelegramGateway,
  QrReader,
  Transcriber,
} from "./ports";
export {
  approveTelegramGroup,
  blockTelegramGroup,
  findReportId,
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
  type LinkedTelegram,
  listLinkedTelegram,
  listTelegramUsers,
  type MyTelegramLink,
  type Team,
  type TelegramUser,
  unlinkMyTelegram,
  unlinkTelegramUser,
} from "./service/links";
export { handleWebhook, WEBHOOK_MAX_BYTES } from "./service/webhook";
export { checkTelegramLaunch, type TelegramLaunch } from "./service/launch";
export { INIT_DATA_MAX_AGE_SECONDS } from "./engine/init-data";
export { OUTBOUND_QUEUED, SEND_SUBSCRIBER, sendOutbound } from "./service/outbound";
export {
  CLOUD_FILE_LIMIT,
  FETCH_SUBSCRIBER,
  type FetchDeps,
  fetchMedia,
  sweepUnheardVoices,
  type FetchOutcome,
  MEDIA_RECEIVED,
} from "./service/media";
export {
  TRANSCRIBE_SUBSCRIBER,
  TRANSCRIPT_READY,
  type TranscribeDeps,
  type TranscribeJob,
  type TranscribeOutcome,
  transcribeVoice,
  VOICE_STORED,
} from "./service/voice";
export {
  MESSAGE_READY,
  STRUCTURE_SUBSCRIBER,
  type StructureDeps,
  structureMessage,
  type StructureOutcome,
  SUGGESTION_CREATED,
  sweepUnstructuredReports,
} from "./service/structure";
export {
  classifyVisit,
  VISIT_CLOSED,
  VISIT_STATUS_SUBSCRIBER,
  type VisitStatusDeps,
  type VisitStatusOutcome,
} from "./service/visit-status";
export {
  UNDERSTAND_SUBSCRIBER,
  type UnderstandDeps,
  understandMessage,
  type UnderstandOutcome,
} from "./service/understand";
export { WORDS_READY } from "./service/intake";
export { causeId } from "./engine/ids";
export {
  confirmSuggestion,
  confirmSuggestionSchema,
  countQueries,
  type Decided,
  listQueries,
  type QueryItem,
  type QueryReport,
  rejectSuggestion,
  resolveSuggestions,
  resolveSuggestionsSchema,
  type ReviewDeps,
  SUGGESTION_DECIDED,
} from "./service/review";
export { sweepOpenVisits, sweepWordlessMedia } from "./service/visits";
export { AUTO_CLOSE_HOUR, sweepAutoClose, sweepVisitChats } from "./service/auto-close";
export { MAX_REMINDERS, sendIdleReminders } from "./service/reminders";
export { ACTIVITY_BUCKETS, type ActivityPoint, getReportActivity } from "./service/activity";
export type { ActivityBucket } from "./schemas";
export { listReportMedia, type ReportHit, type ReportMedia, searchReports } from "./service/search";

export { sendTaskNotice, TASK_NOTICE_SUBSCRIBER } from "./service/task-notice";
export {
  BELL_NOTICE_SUBSCRIBER,
  renderBellNotice,
  sendBellNotice,
  sweepNotices,
} from "./service/notices";
export { VISIT_REPORTED } from "./service/visits";
export {
  archiveQuery,
  askQuery,
  type LaunchBlocker,
  listAskablePeople,
  listLaunchBlockers,
  makeQueryTask,
  type QueryQuestion,
  type QueryTaskView,
  solveLaunchBlocker,
} from "./service/query-actions";
export {
  archiveQuerySchema,
  askQuerySchema,
  projectBlockersSchema,
  queryTaskFormSchema,
  solveBlockerSchema,
} from "./schemas";
