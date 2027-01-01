/** The voice secretary's public API (ADR-123, docs/ARCHITECTURE.md section 4.2). */
export { MAX_CALL_SECONDS, MODEL_IDS } from "./engine/limits";
export type {
  EngineConfig,
  EngineIdentity,
  LineReport,
  TalkEvent,
  TalkMessage,
  TalkModel,
  VoiceProvider,
} from "./ports";
export {
  callIdSchema,
  hangUpSchema,
  requestCallSchema,
  saveMyFormatSchema,
  savePersonSchema,
  saveSettingsSchema,
} from "./schemas";
export {
  CALL_REQUESTED,
  CALL_UNANSWERED,
  type CallView,
  CHECK_LINE_SUBSCRIBER,
  CONNECT_SUBSCRIBER,
  getMyCall,
  hangUp,
  joinCall,
  requestCall,
  secretaryWorker,
} from "./service/calls";
export { checkLine, type LineCheck } from "./service/check-line";
export { connectCall, type ConnectOutcome, sweepSecretary } from "./service/connect";
export {
  getMyFormat,
  getSecretaryOverview,
  type PersonSettings,
  saveMyFormat,
  savePersonFormat,
  saveSecretarySettings,
  type SecretaryOverview,
} from "./service/settings";
export {
  answerCall,
  type AnswerFacts,
  answerTurn,
  type Conversation,
  finishCall,
  getEngineIdentity,
  isCallLive,
  type Said,
  type TurnOutcome,
} from "./service/turn";
